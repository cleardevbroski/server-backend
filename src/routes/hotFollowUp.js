const express = require("express");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const auth = require("../middleware/auth");
const adminOnly = require("../middleware/adminOnly");
const HotEmployee = require("../models/HotFollowUpEmployee");
const HotProject = require("../models/HotFollowUpProject");
const HotLead = require("../models/HotFollowUpLead");
const HotActivity = require("../models/HotFollowUpActivity");
const HotKeyword = require("../models/HotFollowUpKeyword");
const HotWhatsAppTemplate = require("../models/HotFollowUpWhatsAppTemplate");
const { hashPassword, verifyPassword } = require("../utils/password");

const router = express.Router();
const clean = (value, max = 4000) => String(value ?? "").trim().slice(0, max);
const validDate = (value) => { if (!value) return null; const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date; };
const indiaBounds = (date = new Date()) => { const local = new Date(date.toLocaleString("en-US", { timeZone: "Asia/Kolkata" })); local.setHours(0, 0, 0, 0); const start = new Date(local.toLocaleString("en-US", { timeZone: "Asia/Kolkata" })); return { start, end: new Date(start.getTime() + 86400000 - 1) }; };
const DEFAULT_KEYWORDS = ["new", "follow_up_call", "not_picked", "call_later", "client_messaged", "site_visit_scheduled", "site_visit_completed", "site_visit_feedback", "office_visit", "registration", "not_interested", "not_active_lead", "booked_another_project", "loan_issue", "price_issue", "cancelled"];
const present = (lead) => ({ id: String(lead._id), projectId: String(lead.projectId?._id || lead.projectId), project: lead.projectId?.name || "", employeeId: String(lead.employeeId?._id || lead.employeeId), employee: lead.employeeId?.name || "", clientType: lead.clientType, source: lead.source || "admin_assigned", createdByEmployeeId: lead.createdByEmployeeId ? String(lead.createdByEmployeeId?._id || lead.createdByEmployeeId) : "", contactType: lead.contactType, name: lead.name, mobile: lead.mobile, alternateMobile: lead.alternateMobile, email: lead.email, status: lead.status, keyword: lead.keyword, feedback: lead.feedback, nextFollowUpAt: lead.nextFollowUpAt, createdAt: lead.createdAt, updatedAt: lead.updatedAt });
const presentProject = (item) => ({ id: String(item._id), name: item.name, code: item.code, isActive: item.isActive });
const presentEmployee = (item) => ({ id: String(item._id), employeeId: item.employeeId, name: item.name, phone: item.phone, email: item.email, isActive: item.isActive, lastLoginAt: item.lastLoginAt });
const errorResult = (req, res) => { const errors = validationResult(req); if (!errors.isEmpty()) { res.status(400).json({ error: errors.array()[0].msg }); return true; } return false; };
const renderWhatsAppMessage = (message, lead, employee, project) => message.replace(/\{client_name\}/g, lead.name).replace(/\{project_name\}/g, project?.name || "").replace(/\{employee_name\}/g, employee?.name || "").replace(/\{employee_phone\}/g, employee?.phone || "").replace(/\{follow_up_date\}/g, lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "");

async function hotAuth(req, res, next) {
  try {
    const header = String(req.headers.authorization || ""); if (!header.startsWith("Bearer ")) return res.status(401).json({ error: "Hot Follow Up login is required." });
    const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    if (decoded.tokenType !== "hot_follow_up" || !decoded.employeeId) return res.status(401).json({ error: "Invalid Hot Follow Up session." });
    const employee = await HotEmployee.findById(decoded.employeeId);
    if (!employee || !employee.isActive || (decoded.sessionVersion || 0) !== employee.sessionVersion) return res.status(401).json({ error: "Hot Follow Up session expired." });
    req.hotEmployee = employee; next();
  } catch { return res.status(401).json({ error: "Invalid Hot Follow Up session." }); }
}

async function projectExists(id) { return HotProject.findOne({ _id: id, isActive: true }).lean(); }
function populateLead(query) { return query.populate("projectId", "name code").populate("employeeId", "name employeeId"); }

router.post("/employee/login", [body("employeeId").trim().isLength({ min: 3 }), body("password").isLength({ min: 1 })], async (req, res) => {
  if (errorResult(req, res)) return;
  const employee = await HotEmployee.findOne({ employeeId: clean(req.body.employeeId, 40).toUpperCase(), isActive: true }).select("+passwordHash");
  if (!employee || !(await verifyPassword(req.body.password, employee.passwordHash))) return res.status(401).json({ error: "Invalid Hot Follow Up employee credentials." });
  employee.lastLoginAt = new Date(); await employee.save();
  const token = jwt.sign({ employeeId: employee._id, tokenType: "hot_follow_up", sessionVersion: employee.sessionVersion }, process.env.JWT_SECRET, { expiresIn: "12h" });
  return res.json({ token, employee: presentEmployee(employee) });
});
router.get("/employee/me", hotAuth, (req, res) => res.json({ employee: presentEmployee(req.hotEmployee) }));

router.get("/employee/projects", hotAuth, async (_req, res) => res.json({ projects: await HotProject.find({ isActive: true }).sort({ name: 1 }).lean().then((items) => items.map(presentProject)) }));
router.get("/employee/keywords", hotAuth, async (_req, res) => { const items = await HotKeyword.find({ isActive: true }).sort({ label: 1 }).lean(); return res.json({ keywords: items.length ? items.map((item) => ({ id: String(item._id), label: item.label, value: item.value })) : DEFAULT_KEYWORDS.map((value) => ({ id: value, label: value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()), value })) }); });
router.post("/employee/leads/:id/whatsapp", hotAuth, async (req, res) => { const lead = await HotLead.findOne({ _id: req.params.id, employeeId: req.hotEmployee._id, deletedAt: null }).populate("projectId", "name code"); if (!lead) return res.status(404).json({ error: "Hot Follow Up client not found." }); const templates = await HotWhatsAppTemplate.find({ isActive: true, $or: [{ projectId: lead.projectId._id, keyword: lead.keyword }, { projectId: lead.projectId._id, keyword: "" }, { projectId: null, keyword: lead.keyword }, { projectId: null, keyword: "" }] }).sort({ projectId: -1, keyword: -1, isDefault: -1, updatedAt: -1 }).lean(); const template = templates[0]; if (!template) return res.status(404).json({ error: "No active WhatsApp template is configured for this client." }); const message = renderWhatsAppMessage(template.message, lead, req.hotEmployee, lead.projectId); const number = String(lead.mobile).replace(/\D/g, ""); const phone = number.length === 10 ? `91${number}` : number; await HotActivity.create({ leadId: lead._id, employeeId: req.hotEmployee._id, keyword: lead.keyword, feedback: `Opened WhatsApp using template: ${template.name}`, nextFollowUpAt: lead.nextFollowUpAt, outcome: "whatsapp_opened", action: "whatsapp_opened", templateId: template._id }); return res.json({ template: { id: String(template._id), name: template.name }, message, phone, url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}` }); });
router.get("/employee/overview", hotAuth, async (req, res) => {
  const base = { employeeId: req.hotEmployee._id, deletedAt: null };
  const now = new Date(); const { start, end } = indiaBounds(now);
  const [overdue, today, upcoming, counts, activityCounts] = await Promise.all([
    populateLead(HotLead.find({ ...base, nextFollowUpAt: { $lt: now } }).sort({ nextFollowUpAt: 1 }).limit(100)).lean(),
    populateLead(HotLead.find({ ...base, nextFollowUpAt: { $gte: start, $lte: end } }).sort({ nextFollowUpAt: 1 }).limit(100)).lean(),
    populateLead(HotLead.find({ ...base, nextFollowUpAt: { $gt: end } }).sort({ nextFollowUpAt: 1 }).limit(100)).lean(),
    HotLead.aggregate([{ $match: base }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    HotActivity.aggregate([{ $match: { employeeId: req.hotEmployee._id } }, { $facet: { allTime: [{ $count: "count" }], today: [{ $match: { createdAt: { $gte: start, $lte: end } } }, { $count: "count" }] } }]),
  ]);
  return res.json({ employee: presentEmployee(req.hotEmployee), overdue: overdue.map(present), today: today.map(present), upcoming: upcoming.map(present), counts: Object.fromEntries(counts.map((item) => [item._id, item.count])), dashboard: { today: activityCounts[0]?.today?.[0]?.count || 0, allTime: activityCounts[0]?.allTime?.[0]?.count || 0 } });
});

router.get("/employee/leads", hotAuth, async (req, res) => {
  const filter = { employeeId: req.hotEmployee._id, deletedAt: null };
  if (req.query.projectId) filter.projectId = req.query.projectId;
  if (req.query.source === "assigned") filter.$or = [{ source: { $in: ["admin_assigned", "imported"] } }, { source: { $exists: false } }];
  else if (["admin_assigned", "employee_added", "imported"].includes(req.query.source)) filter.source = req.query.source;
  if (["project", "channel_partner"].includes(req.query.clientType)) filter.clientType = req.query.clientType;
  if (["called", "messaged"].includes(req.query.contactType)) filter.contactType = req.query.contactType;
  if (req.query.keyword) filter.keyword = clean(req.query.keyword, 80);
  if (req.query.due === "overdue") filter.nextFollowUpAt = { $lt: new Date() };
  if (req.query.due === "today") { const { start, end } = indiaBounds(); filter.nextFollowUpAt = { $gte: start, $lte: end }; }
  if (req.query.search) { const search = new RegExp(clean(req.query.search, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); filter.$or = [{ name: search }, { mobile: search }, { feedback: search }, { keyword: search }]; }
  const leads = await populateLead(HotLead.find(filter).sort({ nextFollowUpAt: 1, createdAt: -1 }).limit(500)).lean();
  return res.json({ leads: leads.map(present) });
});

router.post("/employee/leads", hotAuth, [body("projectId").isMongoId(), body("name").trim().isLength({ min: 2 }), body("mobile").trim().isLength({ min: 5 }), body("feedback").trim().isLength({ min: 1 }), body("keyword").trim().isLength({ min: 1 })], async (req, res) => {
  if (errorResult(req, res)) return; const project = await projectExists(req.body.projectId); if (!project) return res.status(400).json({ error: "Choose an active project." });
  const lead = await HotLead.create({ projectId: project._id, employeeId: req.hotEmployee._id, createdByEmployeeId: req.hotEmployee._id, source: "employee_added", clientType: req.body.clientType === "channel_partner" ? "channel_partner" : "project", contactType: ["called", "messaged"].includes(req.body.contactType) ? req.body.contactType : "other", name: clean(req.body.name, 120), mobile: clean(req.body.mobile, 20), alternateMobile: clean(req.body.alternateMobile, 20), email: clean(req.body.email, 254).toLowerCase(), status: clean(req.body.status, 80) || "new", keyword: clean(req.body.keyword, 80), feedback: clean(req.body.feedback), nextFollowUpAt: validDate(req.body.nextFollowUpAt) });
  await HotActivity.create({ leadId: lead._id, employeeId: req.hotEmployee._id, keyword: lead.keyword, feedback: lead.feedback, nextFollowUpAt: lead.nextFollowUpAt, outcome: lead.nextFollowUpAt ? "pending" : "completed" });
  return res.status(201).json({ lead: present(await populateLead(HotLead.findById(lead._id)).lean()) });
});

router.get("/employee/leads/:id", hotAuth, async (req, res) => { const item = await populateLead(HotLead.findOne({ _id: req.params.id, employeeId: req.hotEmployee._id, deletedAt: null })).lean(); if (!item) return res.status(404).json({ error: "Hot Follow Up client not found." }); const activities = await HotActivity.find({ leadId: item._id }).sort({ createdAt: -1 }).lean(); return res.json({ lead: present(item), activities: activities.map((a) => ({ ...a, id: String(a._id) })) }); });
router.patch("/employee/leads/:id", hotAuth, async (req, res) => {
  const lead = await HotLead.findOne({ _id: req.params.id, employeeId: req.hotEmployee._id, deletedAt: null }); if (!lead) return res.status(404).json({ error: "Hot Follow Up client not found." });
  const keyword = clean(req.body.keyword, 80); const feedback = clean(req.body.feedback); if (!keyword || !feedback) return res.status(400).json({ error: "Keyword and feedback are required." });
  lead.keyword = keyword; lead.feedback = feedback; lead.status = clean(req.body.status, 80) || lead.status; lead.nextFollowUpAt = validDate(req.body.nextFollowUpAt); await lead.save();
  await HotActivity.create({ leadId: lead._id, employeeId: req.hotEmployee._id, keyword, feedback, nextFollowUpAt: lead.nextFollowUpAt, outcome: req.body.outcome === "cancelled" ? "cancelled" : lead.nextFollowUpAt ? (req.body.outcome === "rescheduled" ? "rescheduled" : "pending") : "completed" });
  return res.json({ lead: present(await populateLead(HotLead.findById(lead._id)).lean()) });
});

router.get("/admin/projects", auth, adminOnly, async (_req, res) => res.json({ projects: await HotProject.find().sort({ name: 1 }).lean().then((items) => items.map(presentProject)) }));
router.get("/admin/keywords", auth, adminOnly, async (_req, res) => res.json({ keywords: await HotKeyword.find().sort({ isActive: -1, label: 1 }).lean().then((items) => items.map((item) => ({ id: String(item._id), label: item.label, value: item.value, isActive: item.isActive }))) }));
router.get("/admin/whatsapp-templates", auth, adminOnly, async (_req, res) => { const items = await HotWhatsAppTemplate.find().populate("projectId", "name").sort({ isActive: -1, updatedAt: -1 }).lean(); return res.json({ templates: items.map((item) => ({ id: String(item._id), name: item.name, message: item.message, projectId: item.projectId?._id ? String(item.projectId._id) : "", project: item.projectId?.name || "All projects", keyword: item.keyword, isDefault: item.isDefault, isActive: item.isActive })) }); });
router.post("/admin/whatsapp-templates", auth, adminOnly, [body("name").trim().isLength({ min: 2 }), body("message").trim().isLength({ min: 1 })], async (req, res) => { try { if (errorResult(req, res)) return; const template = await HotWhatsAppTemplate.create({ name: clean(req.body.name, 120), message: clean(req.body.message, 2000), projectId: req.body.projectId || null, keyword: clean(req.body.keyword, 80), isDefault: Boolean(req.body.isDefault), createdBy: req.user._id }); return res.status(201).json({ template: { id: String(template._id) } }); } catch { return res.status(500).json({ error: "Unable to create WhatsApp template." }); } });
router.patch("/admin/whatsapp-templates/:id", auth, adminOnly, async (req, res) => { const template = await HotWhatsAppTemplate.findByIdAndUpdate(req.params.id, { $set: { ...(req.body.name ? { name: clean(req.body.name, 120) } : {}), ...(req.body.message ? { message: clean(req.body.message, 2000) } : {}), ...(req.body.projectId !== undefined ? { projectId: req.body.projectId || null } : {}), ...(req.body.keyword !== undefined ? { keyword: clean(req.body.keyword, 80) } : {}), ...(typeof req.body.isDefault === "boolean" ? { isDefault: req.body.isDefault } : {}), ...(typeof req.body.isActive === "boolean" ? { isActive: req.body.isActive } : {}) } }, { new: true }); if (!template) return res.status(404).json({ error: "WhatsApp template not found." }); return res.json({ message: "WhatsApp template updated." }); });
router.delete("/admin/whatsapp-templates/:id", auth, adminOnly, async (req, res) => { const template = await HotWhatsAppTemplate.findByIdAndDelete(req.params.id); if (!template) return res.status(404).json({ error: "WhatsApp template not found." }); return res.json({ message: "WhatsApp template deleted." }); });
router.post("/admin/keywords", auth, adminOnly, [body("label").trim().isLength({ min: 2 })], async (req, res) => { try { if (errorResult(req, res)) return; const label = clean(req.body.label, 80); const value = clean(req.body.value, 80).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || label.toLowerCase().replace(/[^a-z0-9]+/g, "_"); const item = await HotKeyword.create({ label, value, createdBy: req.user._id }); return res.status(201).json({ keyword: { id: String(item._id), label: item.label, value: item.value, isActive: item.isActive } }); } catch (error) { if (error.code === 11000) return res.status(409).json({ error: "That keyword already exists." }); return res.status(500).json({ error: "Unable to create keyword." }); } });
router.patch("/admin/keywords/:id", auth, adminOnly, async (req, res) => { const item = await HotKeyword.findByIdAndUpdate(req.params.id, { $set: { ...(req.body.label ? { label: clean(req.body.label, 80) } : {}), ...(typeof req.body.isActive === "boolean" ? { isActive: req.body.isActive } : {}) } }, { new: true }); if (!item) return res.status(404).json({ error: "Keyword not found." }); return res.json({ keyword: { id: String(item._id), label: item.label, value: item.value, isActive: item.isActive } }); });
router.delete("/admin/keywords/:id", auth, adminOnly, async (req, res) => { const item = await HotKeyword.findByIdAndDelete(req.params.id); if (!item) return res.status(404).json({ error: "Keyword not found." }); return res.json({ message: "Keyword deleted." }); });
router.post("/admin/projects", auth, adminOnly, [body("name").trim().isLength({ min: 2 }), body("code").trim().isLength({ min: 2 })], async (req, res) => { try { if (errorResult(req, res)) return; const project = await HotProject.create({ name: clean(req.body.name, 160), code: clean(req.body.code, 40).toUpperCase(), createdBy: req.user._id }); return res.status(201).json({ project: presentProject(project) }); } catch (error) { if (error.code === 11000) return res.status(409).json({ error: "That project code already exists. Choose a different code." }); return res.status(500).json({ error: "Unable to create Hot Follow Up project." }); } });
router.patch("/admin/projects/:id", auth, adminOnly, async (req, res) => { const project = await HotProject.findByIdAndUpdate(req.params.id, { $set: { ...(req.body.name ? { name: clean(req.body.name, 160) } : {}), ...(typeof req.body.isActive === "boolean" ? { isActive: req.body.isActive } : {}) } }, { new: true }); if (!project) return res.status(404).json({ error: "Project not found." }); return res.json({ project: presentProject(project) }); });
router.get("/admin/employees", auth, adminOnly, async (_req, res) => res.json({ employees: await HotEmployee.find().sort({ isActive: -1, name: 1 }).lean().then((items) => items.map(presentEmployee)) }));
router.post("/admin/employees", auth, adminOnly, [body("name").trim().isLength({ min: 2 }).withMessage("Enter an employee name."), body("employeeId").trim().isLength({ min: 3 }).withMessage("Employee ID must be at least 3 characters."), body("password").isLength({ min: 8 }).withMessage("Password must be at least 8 characters.")], async (req, res) => { try { if (errorResult(req, res)) return; const employee = await HotEmployee.create({ name: clean(req.body.name, 120), employeeId: clean(req.body.employeeId, 40).toUpperCase(), phone: clean(req.body.phone, 20), email: clean(req.body.email, 254).toLowerCase(), passwordHash: await hashPassword(req.body.password), createdBy: req.user._id }); return res.status(201).json({ employee: presentEmployee(employee) }); } catch (error) { if (error.code === 11000) return res.status(409).json({ error: "That Hot Follow Up employee ID already exists." }); return res.status(500).json({ error: "Unable to create Hot Follow Up employee." }); } });
router.patch("/admin/employees/:id", auth, adminOnly, async (req, res) => { const employee = await HotEmployee.findById(req.params.id); if (!employee) return res.status(404).json({ error: "Employee not found." }); if (typeof req.body.isActive === "boolean") { employee.isActive = req.body.isActive; employee.sessionVersion += 1; } if (req.body.name) employee.name = clean(req.body.name, 120); await employee.save(); return res.json({ employee: presentEmployee(employee) }); });
router.post("/admin/employees/:id/reset-password", auth, adminOnly, [body("password").isLength({ min: 8 })], async (req, res) => { if (errorResult(req, res)) return; const employee = await HotEmployee.findById(req.params.id).select("+passwordHash"); if (!employee) return res.status(404).json({ error: "Employee not found." }); employee.passwordHash = await hashPassword(req.body.password); employee.sessionVersion += 1; await employee.save(); return res.json({ message: "Hot Follow Up password reset." }); });
router.get("/admin/leads", auth, adminOnly, async (req, res) => { const filter = { deletedAt: null }; if (req.query.projectId) filter.projectId = req.query.projectId; if (req.query.employeeId) filter.employeeId = req.query.employeeId; if (req.query.source === "assigned") filter.$or = [{ source: { $in: ["admin_assigned", "imported"] } }, { source: { $exists: false } }]; else if (["admin_assigned", "employee_added", "imported"].includes(req.query.source)) filter.source = req.query.source; if (req.query.due === "overdue") filter.nextFollowUpAt = { $lt: new Date() }; if (req.query.due === "upcoming") filter.nextFollowUpAt = { $gt: new Date() }; if (req.query.due === "today") { const { start, end } = indiaBounds(); filter.nextFollowUpAt = { $gte: start, $lte: end }; } const leads = await populateLead(HotLead.find(filter).sort({ nextFollowUpAt: 1, updatedAt: -1 }).limit(1000)).lean(); return res.json({ leads: leads.map(present) }); });
async function createAdminLead(req, row) {
  const project = await projectExists(row.projectId); const employee = await HotEmployee.findOne({ _id: row.employeeId, isActive: true });
  if (!project || !employee) throw Object.assign(new Error("Choose an active project and employee."), { statusCode: 400 });
  const lead = await HotLead.create({ projectId: project._id, employeeId: employee._id, source: "imported", clientType: row.clientType === "channel_partner" ? "channel_partner" : "project", contactType: ["called", "messaged"].includes(row.contactType) ? row.contactType : "other", name: clean(row.name, 120), mobile: clean(row.mobile, 20), alternateMobile: clean(row.alternateMobile, 20), email: clean(row.email, 254).toLowerCase(), status: clean(row.status, 80) || "new", keyword: clean(row.keyword, 80) || "new", feedback: clean(row.feedback, 4000) || "Imported client", nextFollowUpAt: validDate(row.nextFollowUpAt) });
  await HotActivity.create({ leadId: lead._id, employeeId: employee._id, keyword: lead.keyword, feedback: lead.feedback, nextFollowUpAt: lead.nextFollowUpAt, outcome: lead.nextFollowUpAt ? "pending" : "completed" });
  return lead;
}
router.post("/admin/leads", auth, adminOnly, async (req, res) => { try { const lead = await createAdminLead(req, req.body); return res.status(201).json({ message: "Client assigned to employee.", lead: present(await populateLead(HotLead.findById(lead._id)).lean()) }); } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Unable to assign client." }); } });
router.post("/admin/leads/import", auth, adminOnly, async (req, res) => { const rows = Array.isArray(req.body.leads) ? req.body.leads.slice(0, 1000) : []; if (!rows.length) return res.status(400).json({ error: "Upload at least one client row." }); const imported = []; try { for (const row of rows) imported.push(await createAdminLead(req, row)); return res.status(201).json({ message: `${imported.length} client(s) imported and assigned.`, count: imported.length }); } catch (error) { return res.status(error.statusCode || 400).json({ error: error.message || "Unable to import clients." }); } });
router.delete("/admin/leads/:id", auth, adminOnly, async (req, res) => { const lead = await HotLead.findByIdAndUpdate(req.params.id, { $set: { deletedAt: new Date(), deletedBy: req.user._id } }); if (!lead) return res.status(404).json({ error: "Client not found." }); return res.json({ message: "Hot Follow Up client deleted." }); });

module.exports = router;

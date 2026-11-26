const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpProject", required: true, index: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpEmployee", required: true, index: true },
  clientType: { type: String, enum: ["project", "channel_partner"], default: "project", index: true },
  source: { type: String, enum: ["admin_assigned", "employee_added", "imported"], default: "admin_assigned", index: true },
  createdByEmployeeId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpEmployee", default: null, index: true },
  contactType: { type: String, enum: ["called", "messaged", "other"], default: "called", index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  mobile: { type: String, required: true, trim: true, maxlength: 20, index: true },
  alternateMobile: { type: String, default: "", trim: true, maxlength: 20 },
  email: { type: String, default: "", lowercase: true, trim: true, maxlength: 254 },
  status: { type: String, default: "new", trim: true, maxlength: 80, index: true },
  keyword: { type: String, default: "new", trim: true, maxlength: 80, index: true },
  feedback: { type: String, default: "", trim: true, maxlength: 4000 },
  nextFollowUpAt: { type: Date, default: null, index: true },
  deletedAt: { type: Date, default: null, index: true },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true });

schema.index({ employeeId: 1, projectId: 1, deletedAt: 1, nextFollowUpAt: 1 });
module.exports = mongoose.model("HotFollowUpLead", schema);

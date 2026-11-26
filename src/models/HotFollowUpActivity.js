const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  leadId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpLead", required: true, index: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpEmployee", required: true, index: true },
  keyword: { type: String, required: true, trim: true, maxlength: 80 },
  feedback: { type: String, required: true, trim: true, maxlength: 4000 },
  nextFollowUpAt: { type: Date, default: null, index: true },
  outcome: { type: String, default: "pending", enum: ["pending", "completed", "rescheduled", "cancelled", "not_required", "whatsapp_opened"] },
  action: { type: String, default: "follow_up" },
  templateId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpWhatsAppTemplate", default: null },
}, { timestamps: true });

schema.index({ employeeId: 1, createdAt: -1 });
module.exports = mongoose.model("HotFollowUpActivity", schema);

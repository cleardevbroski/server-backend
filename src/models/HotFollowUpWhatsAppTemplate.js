const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 2000 },
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: "HotFollowUpProject", default: null, index: true },
  keyword: { type: String, default: "", trim: true, maxlength: 80, index: true },
  isDefault: { type: Boolean, default: false, index: true },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

module.exports = mongoose.model("HotFollowUpWhatsAppTemplate", schema);

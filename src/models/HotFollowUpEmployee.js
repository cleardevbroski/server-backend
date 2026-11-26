const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  employeeId: { type: String, required: true, unique: true, uppercase: true, trim: true, minlength: 3, maxlength: 40, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, default: "", trim: true, maxlength: 20 },
  email: { type: String, default: "", lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  isActive: { type: Boolean, default: true, index: true },
  sessionVersion: { type: Number, default: 0 },
  lastLoginAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

module.exports = mongoose.model("HotFollowUpEmployee", schema);

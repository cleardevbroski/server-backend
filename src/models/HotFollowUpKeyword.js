const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 80 },
  value: { type: String, required: true, trim: true, lowercase: true, maxlength: 80, unique: true },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

module.exports = mongoose.model("HotFollowUpKeyword", schema);

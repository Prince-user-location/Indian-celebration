class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function errorHandler(err, req, res, next) {
  if (err.name === 'ZodError') return res.status(400).json({ message: 'Validation failed', errors: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
  if (err.code === 11000) return res.status(409).json({ message: 'Already exists' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 && status !== 502 ? 'Server error' : err.message });
}
module.exports = { AppError, errorHandler };

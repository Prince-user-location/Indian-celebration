'use strict';
/* Har service yahi error use karti hai: code (machine ke liye), message (insaan ke liye), status (HTTP) */
class AppError extends Error {
    constructor(code, message, status = 400, extra) {
        super(message);
        this.name = 'AppError';
        this.code = code;
        this.status = status;
        if (extra !== undefined) this.extra = extra;
    }
}
module.exports = { AppError };

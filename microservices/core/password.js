'use strict';
/* Password hashing: bcrypt algorithm. Pehle "bcryptjs" (pure JS, Termux/Render dono par bina compile ke chalta hai),
   na mile to native "bcrypt". Dono ka hash aapas me compatible hai. */
function loadBcrypt() {
    for (const name of ['bcryptjs', 'bcrypt']) {
        try { return require(name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
    }
    throw new Error('bcryptjs install nahi hai. Chalao: npm install bcryptjs');
}

function createPasswordHasher({ rounds = 12, bcrypt } = {}) {
    const lib = bcrypt || loadBcrypt();
    let dummy = null;
    return {
        hash: pw => lib.hash(pw, rounds),
        compare: (pw, hash) => lib.compare(pw, hash),
        // Email na mile tab bhi utna hi time lagao, taaki response time se pata na chale ki account hai ya nahi
        async dummyCompare(pw) {
            if (!dummy) dummy = await lib.hash('not-a-real-password-for-timing', rounds);
            await lib.compare(String(pw), dummy);
            return false;
        }
    };
}
module.exports = { createPasswordHasher };

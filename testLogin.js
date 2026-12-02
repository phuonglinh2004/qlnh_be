// Chạy trong thư mục backend:  node testLogin.js
// Cho biết backend đang kết nối vào MySQL nào và mật khẩu 123456 có khớp với admin không.
require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('./config/db');

(async () => {
    try {
        const [[info]] = await db.query(
            'SELECT DATABASE() AS db, @@port AS port, @@version AS version, @@datadir AS datadir'
        );
        console.log('--- Backend đang kết nối tới ---');
        console.log('Database :', info.db);
        console.log('Cổng     :', info.port);
        console.log('Phiên bản:', info.version);
        console.log('Thư mục  :', info.datadir);

        const [users] = await db.query('SELECT username, password FROM users');
        console.log('\n--- Tài khoản trong database này ---');
        for (const u of users) {
            const ok = await bcrypt.compare('123456', u.password);
            console.log(
                `${u.username.padEnd(10)} độ dài hash: ${String(u.password.length).padEnd(4)} đầu: ${u.password.slice(0, 7)}  khớp 123456? ${ok}`
            );
        }
    } catch (err) {
        console.error('Lỗi:', err.message);
    }
    process.exit(0);
})();
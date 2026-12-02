// const db = require('../config/db');
// const bcrypt = require('bcrypt');
//
// // Lấy danh sách nhân viên
// exports.getAllStaff = async (req, res) => {
//     try {
//         // Không trả về password
//         const [staff] = await db.query('SELECT user_id, username, full_name, role, is_active, created_at FROM users ORDER BY created_at DESC');
//         res.json(staff);
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi lấy danh sách nhân viên' });
//     }
// };
//
// // Tạo tài khoản nhân viên mới
// exports.createStaff = async (req, res) => {
//     const { username, password, full_name, role } = req.body;
//     try {
//         // 1. Kiểm tra username tồn tại chưa
//         const [existing] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
//         if (existing.length > 0) {
//             return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại!' });
//         }
//
//         // 2. Mã hóa mật khẩu
//         const salt = await bcrypt.genSalt(10);
//         const hashedPassword = await bcrypt.hash(password, salt);
//
//         // 3. Lưu vào database
//         await db.query(
//             'INSERT INTO users (username, password, full_name, role) VALUES (?, ?, ?, ?)',
//             [username, hashedPassword, full_name, role]
//         );
//
//         res.status(201).json({ message: 'Tạo tài khoản nhân viên thành công!' });
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi tạo tài khoản: ' + error.message });
//     }
// };
//
// // Khóa / Mở khóa tài khoản nhân viên
// exports.toggleStaffStatus = async (req, res) => {
//     const { id } = req.params;
//     try {
//         const [user] = await db.query('SELECT is_active FROM users WHERE user_id = ?', [id]);
//         if (user.length === 0) return res.status(404).json({ error: 'Không tìm thấy nhân viên' });
//
//         const newStatus = !user[0].is_active;
//         await db.query('UPDATE users SET is_active = ? WHERE user_id = ?', [newStatus, id]);
//
//         res.json({ message: 'Cập nhật trạng thái thành công', is_active: newStatus });
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi cập nhật trạng thái' });
//     }
// };

const db = require('../config/db');
const bcrypt = require('bcrypt');

const ROLES = ['admin', 'waiter', 'cashier', 'kitchen'];
const MIN_PASSWORD = 6;

// Lấy danh sách nhân viên (không trả về mật khẩu)
exports.getAllStaff = async (req, res) => {
    try {
        const [staff] = await db.query(
            'SELECT user_id, username, full_name, role, is_active, created_at FROM users ORDER BY created_at DESC'
        );
        res.json(staff);
    } catch (error) {
        res.status(500).json({ error: 'Lỗi lấy danh sách nhân viên' });
    }
};

// Tạo tài khoản nhân viên mới
exports.createStaff = async (req, res) => {
    const username = String(req.body.username || '').trim();
    const full_name = String(req.body.full_name || '').trim();
    const { password, role } = req.body;

    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) {
        return res.status(400).json({ error: 'Tên đăng nhập 3-30 ký tự, chỉ gồm chữ, số, dấu . _ -' });
    }
    if (!full_name) return res.status(400).json({ error: 'Vui lòng nhập họ tên' });
    if (!password || String(password).length < MIN_PASSWORD) {
        return res.status(400).json({ error: `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự` });
    }
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Vai trò không hợp lệ' });

    try {
        const [existing] = await db.query('SELECT user_id FROM users WHERE username = ?', [username]);
        if (existing.length > 0) {
            return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại!' });
        }

        const hashedPassword = await bcrypt.hash(String(password), 10);
        await db.query(
            'INSERT INTO users (username, password, full_name, role) VALUES (?, ?, ?, ?)',
            [username, hashedPassword, full_name, role]
        );
        res.status(201).json({ message: 'Tạo tài khoản nhân viên thành công!' });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi tạo tài khoản: ' + error.message });
    }
};

// Khóa / Mở khóa tài khoản
exports.toggleStaffStatus = async (req, res) => {
    const { id } = req.params;
    if (Number(id) === req.user.id) {
        return res.status(400).json({ error: 'Bạn không thể tự khóa tài khoản của chính mình' });
    }
    try {
        const [user] = await db.query('SELECT is_active FROM users WHERE user_id = ?', [id]);
        if (user.length === 0) return res.status(404).json({ error: 'Không tìm thấy nhân viên' });

        const newStatus = !user[0].is_active;
        await db.query('UPDATE users SET is_active = ? WHERE user_id = ?', [newStatus, id]);
        res.json({ message: 'Cập nhật trạng thái thành công', is_active: newStatus });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi cập nhật trạng thái' });
    }
};

// Admin đặt lại mật khẩu cho nhân viên (khi nhân viên quên mật khẩu)
exports.resetStaffPassword = async (req, res) => {
    const { id } = req.params;
    const { password } = req.body;
    if (!password || String(password).length < MIN_PASSWORD) {
        return res.status(400).json({ error: `Mật khẩu mới cần ít nhất ${MIN_PASSWORD} ký tự` });
    }
    try {
        const [user] = await db.query('SELECT user_id FROM users WHERE user_id = ?', [id]);
        if (user.length === 0) return res.status(404).json({ error: 'Không tìm thấy nhân viên' });

        const hashed = await bcrypt.hash(String(password), 10);
        await db.query('UPDATE users SET password = ? WHERE user_id = ?', [hashed, id]);
        res.json({ message: 'Đã đặt lại mật khẩu' });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi đặt lại mật khẩu' });
    }
};

// Nhân viên tự đổi mật khẩu của mình (phải nhập đúng mật khẩu hiện tại)
exports.changeMyPassword = async (req, res) => {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) {
        return res.status(400).json({ error: 'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới' });
    }
    if (String(new_password).length < MIN_PASSWORD) {
        return res.status(400).json({ error: `Mật khẩu mới cần ít nhất ${MIN_PASSWORD} ký tự` });
    }
    try {
        const [rows] = await db.query('SELECT password FROM users WHERE user_id = ?', [req.user.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy tài khoản' });

        const ok = await bcrypt.compare(String(old_password), rows[0].password);
        if (!ok) return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });

        const hashed = await bcrypt.hash(String(new_password), 10);
        await db.query('UPDATE users SET password = ? WHERE user_id = ?', [hashed, req.user.id]);
        res.json({ message: 'Đổi mật khẩu thành công' });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi đổi mật khẩu' });
    }
};
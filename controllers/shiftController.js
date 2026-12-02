// const db = require('../config/db');
//
// // Mở ca
// exports.openShift = async (req, res) => {
//     const { user_id, starting_cash } = req.body;
//     try {
//         const [open] = await db.query('SELECT * FROM shifts WHERE user_id = ? AND status = "open"', [user_id]);
//         if (open.length > 0) return res.status(400).json({ error: 'Bạn đang có ca làm việc chưa đóng!' });
//
//         await db.query('INSERT INTO shifts (user_id, starting_cash) VALUES (?, ?)', [user_id, starting_cash || 0]);
//         res.status(201).json({ message: 'Mở ca thành công!' });
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi mở ca' });
//     }
// };
//
// // Lấy ca hiện tại
// exports.getCurrentShift = async (req, res) => {
//     const { user_id } = req.params;
//     try {
//         const [shifts] = await db.query('SELECT * FROM shifts WHERE user_id = ? AND status = "open" LIMIT 1', [user_id]);
//         res.json(shifts.length > 0 ? shifts[0] : null);
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi lấy ca' });
//     }
// };
//
// // Đóng ca & tính doanh thu
// exports.closeShift = async (req, res) => {
//     const { shift_id } = req.body;
//     try {
//         const [shift] = await db.query('SELECT * FROM shifts WHERE shift_id = ?', [shift_id]);
//         const startTime = shift[0].start_time;
//
//         // Tính tổng doanh thu từ lúc mở ca
//         const [revenue] = await db.query('SELECT SUM(amount) as total FROM payments WHERE paid_at >= ?', [startTime]);
//         const totalRevenue = revenue[0].total || 0;
//
//         await db.query('UPDATE shifts SET end_time = NOW(), total_revenue = ?, status = "closed" WHERE shift_id = ?', [totalRevenue, shift_id]);
//         res.json({ message: 'Đóng ca thành công!', totalRevenue });
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi đóng ca' });
//     }
// };
//
// // Cập nhật trạng thái bàn sang "Chờ thanh toán" (Màu vàng)
// exports.requestPayment = async (req, res) => {
//     const { table_id } = req.body;
//     try {
//         await db.query('UPDATE tables SET status = "waiting_payment" WHERE table_id = ?', [table_id]);
//         res.json({ message: 'Đã chuyển sang chờ thanh toán' });
//     } catch (error) {
//         res.status(500).json({ error: 'Lỗi cập nhật bàn' });
//     }
// };

const db = require('../config/db');

// Mở ca: lấy người dùng từ token (không tin user_id do trình duyệt gửi lên)
exports.openShift = async (req, res) => {
    const userId = req.user.id;
    const starting_cash = Number(req.body.starting_cash) || 0;
    try {
        const [open] = await db.query('SELECT shift_id FROM shifts WHERE user_id = ? AND status = "open"', [userId]);
        if (open.length > 0) return res.status(400).json({ error: 'Bạn đang có ca làm việc chưa đóng!' });

        await db.query('INSERT INTO shifts (user_id, starting_cash) VALUES (?, ?)', [userId, starting_cash]);
        res.status(201).json({ message: 'Mở ca thành công!' });
    } catch (error) {
        console.error('LỖI MỞ CA:', error);
        res.status(500).json({ error: 'Lỗi mở ca' });
    }
};

// Lấy ca đang mở của chính người đăng nhập
exports.getCurrentShift = async (req, res) => {
    try {
        const [shifts] = await db.query(
            'SELECT * FROM shifts WHERE user_id = ? AND status = "open" ORDER BY shift_id DESC LIMIT 1',
            [req.user.id]
        );
        res.json(shifts.length > 0 ? shifts[0] : null);
    } catch (error) {
        console.error('LỖI LẤY CA:', error);
        res.status(500).json({ error: 'Lỗi lấy ca' });
    }
};

// Đóng ca: chỉ cộng các thanh toán đã gắn với đúng ca này (payments.shift_id)
exports.closeShift = async (req, res) => {
    const { shift_id } = req.body;
    try {
        const [rows] = await db.query('SELECT * FROM shifts WHERE shift_id = ?', [shift_id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy ca làm việc' });

        const shift = rows[0];
        if (shift.status === 'closed') return res.status(400).json({ error: 'Ca này đã được đóng rồi' });
        if (shift.user_id !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Bạn không thể đóng ca của người khác' });
        }

        const [[sum]] = await db.query(
            `SELECT COALESCE(SUM(amount), 0) AS total,
                    COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN amount END), 0) AS cash,
                    COALESCE(SUM(CASE WHEN payment_method = 'vietqr' THEN amount END), 0) AS vietqr,
                    COUNT(*) AS orders
             FROM payments WHERE shift_id = ?`,
            [shift_id]
        );

        await db.query(
            'UPDATE shifts SET end_time = NOW(), total_revenue = ?, status = "closed" WHERE shift_id = ?',
            [sum.total, shift_id]
        );

        res.json({
            message: 'Đóng ca thành công!',
            totalRevenue: Number(sum.total),
            cashRevenue: Number(sum.cash),
            vietqrRevenue: Number(sum.vietqr),
            orderCount: Number(sum.orders),
            expectedCash: Number(shift.starting_cash) + Number(sum.cash), // tiền mặt cần có trong két
        });
    } catch (error) {
        console.error('LỖI ĐÓNG CA:', error);
        res.status(500).json({ error: 'Lỗi đóng ca' });
    }
};

// Lịch sử ca: admin xem tất cả, nhân viên khác chỉ xem ca của mình
exports.getShiftHistory = async (req, res) => {
    const isAdmin = req.user.role === 'admin';
    try {
        const [rows] = await db.query(
            `SELECT s.shift_id, s.user_id, u.full_name, u.username, u.role,
                    s.start_time, s.end_time, s.starting_cash, s.status, s.total_revenue,
                    COALESCE(SUM(p.amount), 0) AS live_revenue,
                    COALESCE(SUM(CASE WHEN p.payment_method = 'cash' THEN p.amount END), 0) AS cash_total,
                    COALESCE(SUM(CASE WHEN p.payment_method = 'vietqr' THEN p.amount END), 0) AS vietqr_total,
                    COUNT(p.payment_id) AS order_count
             FROM shifts s
             JOIN users u ON u.user_id = s.user_id
             LEFT JOIN payments p ON p.shift_id = s.shift_id
             ${isAdmin ? '' : 'WHERE s.user_id = ?'}
             GROUP BY s.shift_id, u.user_id
             ORDER BY s.start_time DESC
             LIMIT 100`,
            isAdmin ? [] : [req.user.id]
        );

        res.json(rows.map((r) => ({
            shift_id: r.shift_id,
            full_name: r.full_name,
            username: r.username,
            role: r.role,
            start_time: r.start_time,
            end_time: r.end_time,
            starting_cash: Number(r.starting_cash),
            status: r.status,
            // ca đã đóng: dùng số đã chốt; ca đang mở: tính trực tiếp
            revenue: r.status === 'closed' ? Number(r.total_revenue) : Number(r.live_revenue),
            cash_total: Number(r.cash_total),
            vietqr_total: Number(r.vietqr_total),
            order_count: Number(r.order_count),
        })));
    } catch (error) {
        console.error('LỖI LỊCH SỬ CA:', error);
        res.status(500).json({ error: 'Lỗi lấy lịch sử ca' });
    }
};

// Cập nhật trạng thái bàn sang "Chờ thanh toán" (Màu vàng)
exports.requestPayment = async (req, res) => {
    const { table_id } = req.body;
    try {
        await db.query('UPDATE tables SET status = "waiting_payment" WHERE table_id = ?', [table_id]);
        res.json({ message: 'Đã chuyển sang chờ thanh toán' });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi cập nhật bàn' });
    }
};
const db = require('../config/db');
const { normalizePhone, isValidPhone } = require('../utils/phone');

// Thu ngân nhập SĐT khách ở màn hình thanh toán -> gắn khách vào các đơn đang mở của bàn
// (để cộng điểm và dùng điểm). Chưa có khách thì tạo hồ sơ mới (chưa kích hoạt tài khoản).
exports.attachCustomerToTable = async (req, res) => {
    const { tableId } = req.params;
    const phone = normalizePhone(req.body.phone);
    const fullName = String(req.body.full_name || '').trim().slice(0, 100);

    if (!isValidPhone(phone)) {
        return res.status(400).json({ error: 'Số điện thoại không hợp lệ (10 số, bắt đầu bằng 0)' });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [orders] = await connection.query(
            `SELECT order_id FROM orders
             WHERE table_id = ? AND order_status NOT IN ('paid','cancelled') FOR UPDATE`,
            [tableId]
        );
        if (orders.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: 'Bàn này chưa có đơn hàng để gắn khách' });
        }

        const [rows] = await connection.query(
            'SELECT customer_id, full_name, phone, points FROM customers WHERE phone = ?',
            [phone]
        );

        let customer;
        if (rows.length > 0) {
            customer = rows[0];
        } else {
            if (!fullName) {
                await connection.rollback();
                return res.status(404).json({
                    error: 'Số điện thoại này chưa có trong hệ thống. Nhập tên khách để tạo mới.',
                    need_name: true,
                });
            }
            const [created] = await connection.query(
                'INSERT INTO customers (phone, full_name, points) VALUES (?, ?, 0)',
                [phone, fullName]
            );
            customer = { customer_id: created.insertId, full_name: fullName, phone, points: 0 };
        }

        await connection.query(
            `UPDATE orders SET customer_id = ?
             WHERE table_id = ? AND order_status NOT IN ('paid','cancelled')`,
            [customer.customer_id, tableId]
        );

        await connection.commit();
        res.json({
            message: 'Đã gắn khách vào hóa đơn',
            customer: {
                customer_id: customer.customer_id,
                full_name: customer.full_name,
                phone: customer.phone,
                points: Number(customer.points) || 0,
            },
        });
    } catch (error) {
        await connection.rollback();
        console.error('LỖI GẮN KHÁCH VÀO BÀN:', error);
        res.status(500).json({ error: 'Lỗi gắn khách vào hóa đơn' });
    } finally {
        connection.release();
    }
};

// Danh sách bàn công khai (chỉ mã bàn, số bàn, số chỗ) để khách tự chọn bàn khi vào /order mà chưa có mã bàn
exports.getPublicTables = async (req, res) => {
    try {
        const [rows] = await db.query('SELECT table_id, table_number, capacity, status FROM tables ORDER BY table_id');
        res.json(rows);
    } catch (error) {
        console.error('LỖI LẤY DANH SÁCH BÀN CÔNG KHAI:', error);
        res.status(500).json({ error: 'Lỗi lấy danh sách bàn' });
    }
};
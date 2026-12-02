// const db = require('../config/db');
//
// // 1. Khách hàng gửi yêu cầu đặt bàn (Không cần đăng nhập / Token)
// exports.createReservation = async (req, res) => {
//     const { full_name, phone, guest_count, reservation_time, note } = req.body;
//
//     if (!full_name || !phone || !guest_count || !reservation_time) {
//         return res.status(400).json({ error: 'Vui lòng nhập đủ Họ tên, SĐT, Số lượng khách và Thời gian!' });
//     }
//
//     try {
//         // Tự động kiểm tra hoặc lưu thông tin khách vào bảng customers để tích điểm sau này
//         let customerId = null;
//         const [existingCustomer] = await db.query('SELECT customer_id FROM customers WHERE phone = ?', [phone]);
//
//         if (existingCustomer.length > 0) {
//             customerId = existingCustomer[0].customer_id;
//         } else {
//             const [newCust] = await db.query(
//                 'INSERT INTO customers (phone, full_name) VALUES (?, ?)',
//                 [phone, full_name]
//             );
//             customerId = newCust.insertId;
//         }
//
//         // Tạo đơn đặt bàn với trạng thái mặc định 'pending' (Chờ duyệt)
//         await db.query(
//             `INSERT INTO reservations (customer_id, guest_count, reservation_time, note, status)
//              VALUES (?, ?, ?, ?, 'pending')`,
//             [customerId, guest_count, reservation_time, note || '']
//         );
//
//         res.status(201).json({ message: 'Đặt bàn thành công! Nhà hàng sẽ liên hệ xác nhận sớm nhất.' });
//     } catch (error) {
//         console.error("LỖI ĐẶT BÀN KHÁCH:", error);
//         res.status(500).json({ error: 'Lỗi máy chủ khi gửi yêu cầu đặt bàn' });
//     }
// };
//
// // 2. Lấy danh sách đặt bàn (Thu ngân / Phục vụ / Admin)
// exports.getAllReservations = async (req, res) => {
//     try {
//         const query = `
//             SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone, t.table_number
//             FROM reservations r
//             LEFT JOIN customers c ON r.customer_id = c.customer_id
//             LEFT JOIN tables t ON r.table_id = t.table_id
//             ORDER BY r.reservation_time DESC
//         `;
//         const [rows] = await db.query(query);
//         res.json(rows);
//     } catch (error) {
//         console.error("LỖI LẤY DANH SÁCH ĐẶT BÀN:", error);
//         res.status(500).json({ error: 'Lỗi lấy danh sách đặt bàn' });
//     }
// };
//
// // 3. Duyệt / Hủy đơn đặt bàn
// exports.updateReservationStatus = async (req, res) => {
//     const { id } = req.params;
//     const { status, table_id } = req.body; // status: 'confirmed', 'cancelled'
//
//     try {
//         const [existing] = await db.query('SELECT * FROM reservations WHERE reservation_id = ?', [id]);
//         if (existing.length === 0) {
//             return res.status(404).json({ error: 'Không tìm thấy đơn đặt bàn' });
//         }
//
//         await db.query(
//             'UPDATE reservations SET status = ?, table_id = COALESCE(?, table_id) WHERE reservation_id = ?',
//             [status, table_id || null, id]
//         );
//
//         // Nếu Duyệt và có gán bàn, chuyển trạng thái bàn sang 'reserved' (Đã đặt)
//         if (status === 'confirmed' && (table_id || existing[0].table_id)) {
//             const targetTableId = table_id || existing[0].table_id;
//             await db.query('UPDATE tables SET status = "reserved" WHERE table_id = ?', [targetTableId]);
//         }
//
//         res.json({ message: 'Cập nhật trạng thái đặt bàn thành công!' });
//     } catch (error) {
//         console.error("LỖI CẬP NHẬT ĐẶT BÀN:", error);
//         res.status(500).json({ error: 'Lỗi cập nhật trạng thái đặt bàn' });
//     }
// };


const db = require('../config/db');
const { normalizePhone, isValidPhone } = require('../utils/phone');

const CONFLICT_MINUTES = 120; // hai lịch cùng bàn phải cách nhau tối thiểu 2 giờ
const SEATED_HOURS = 3;       // khách đã ngồi vào bàn được tính trong 3 giờ

// Các chuyển trạng thái được phép
const ALLOWED = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['confirmed', 'cancelled', 'no_show'], // confirmed -> confirmed = đổi bàn
};

// Tìm lịch khác (đã duyệt hoặc đã đến) trùng bàn, trùng giờ
async function findConflict(executor, tableId, reservationId, time) {
    const [rows] = await executor.query(
        `SELECT reservation_id FROM reservations
         WHERE table_id = ? AND reservation_id != ? AND status IN ('confirmed','seated')
           AND ABS(TIMESTAMPDIFF(MINUTE, reservation_time, ?)) < ?
         LIMIT 1`,
        [tableId, reservationId, time, CONFLICT_MINUTES]
    );
    return rows.length > 0;
}

// 1. Khách gửi yêu cầu đặt bàn (không cần đăng nhập)
exports.createReservation = async (req, res) => {
    const { full_name, guest_count, reservation_time, note, table_id } = req.body;
    const assignedTableId = table_id ? parseInt(table_id, 10) : null;
    const phone = normalizePhone(req.body.phone);
    const guests = parseInt(guest_count, 10);
    const name = String(full_name || '').trim().slice(0, 100);

    if (!name || !phone || !guests || !reservation_time) {
        return res.status(400).json({ error: 'Vui lòng nhập đủ Họ tên, SĐT, Số lượng khách và Thời gian!' });
    }
    if (!isValidPhone(phone)) {
        return res.status(400).json({ error: 'Số điện thoại không hợp lệ (10 số, bắt đầu bằng 0)' });
    }
    if (guests < 1 || guests > 50) {
        return res.status(400).json({ error: 'Số lượng khách phải từ 1 đến 50 người' });
    }

    try {
        const [[check]] = await db.query('SELECT (? >= NOW() - INTERVAL 5 MINUTE) AS ok', [reservation_time]);
        if (!check.ok) {
            return res.status(400).json({ error: 'Thời gian đặt bàn không hợp lệ hoặc đã qua!' });
        }

        // SĐT là chìa khóa: đã có hồ sơ thì dùng lại, chưa có thì tạo hồ sơ (chưa kích hoạt tài khoản)
        let customerId;
        const [existing] = await db.query('SELECT customer_id FROM customers WHERE phone = ?', [phone]);
        if (existing.length > 0) {
            customerId = existing[0].customer_id;
        } else {
            const [created] = await db.query('INSERT INTO customers (phone, full_name) VALUES (?, ?)', [phone, name]);
            customerId = created.insertId;
        }

        await db.query(
            `INSERT INTO reservations (customer_id, guest_count, reservation_time, note, status, table_id)
             VALUES (?, ?, ?, ?, 'pending', ?)`,
            [customerId, guests, reservation_time, String(note || '').slice(0, 255), assignedTableId]
        );

        res.status(201).json({ message: 'Đặt bàn thành công! Nhà hàng sẽ liên hệ xác nhận sớm nhất.' });
    } catch (error) {
        console.error('LỖI ĐẶT BÀN KHÁCH:', error);
        res.status(500).json({ error: 'Lỗi máy chủ khi gửi yêu cầu đặt bàn' });
    }
};

// 2. Danh sách đặt bàn (chờ duyệt và sắp tới lên trước)
exports.getAllReservations = async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone,
                   c.points AS customer_points, t.table_number
            FROM reservations r
            LEFT JOIN customers c ON r.customer_id = c.customer_id
            LEFT JOIN tables t ON r.table_id = t.table_id
            ORDER BY FIELD(r.status, 'pending', 'confirmed', 'seated', 'no_show', 'cancelled'),
                     (CASE WHEN r.status IN ('pending', 'confirmed') THEN r.reservation_time END) ASC,
                     r.reservation_time DESC
            LIMIT 300
        `);
        res.json(rows);
    } catch (error) {
        console.error('LỖI LẤY DANH SÁCH ĐẶT BÀN:', error);
        res.status(500).json({ error: 'Lỗi lấy danh sách đặt bàn' });
    }
};

// 3. Duyệt (có thể gán hoặc đổi bàn), hủy, hoặc đánh dấu khách không đến
exports.updateReservationStatus = async (req, res) => {
    const { id } = req.params;
    const { status, table_id } = req.body;

    try {
        const [rows] = await db.query('SELECT * FROM reservations WHERE reservation_id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy đơn đặt bàn' });
        const r = rows[0];

        if (!(ALLOWED[r.status] || []).includes(status)) {
            return res.status(400).json({ error: 'Không thể chuyển đơn này sang trạng thái đó' });
        }

        let tableToSet = null;
        if (status === 'confirmed' && table_id) {
            const [tbl] = await db.query('SELECT table_id, table_number, capacity FROM tables WHERE table_id = ?', [table_id]);
            if (tbl.length === 0) return res.status(404).json({ error: 'Bàn không tồn tại' });
            if (tbl[0].capacity < r.guest_count) {
                return res.status(400).json({ error: `${tbl[0].table_number} chỉ có ${tbl[0].capacity} chỗ, không đủ cho ${r.guest_count} khách` });
            }
            if (await findConflict(db, table_id, r.reservation_id, r.reservation_time)) {
                return res.status(409).json({ error: `${tbl[0].table_number} đã có lịch khác gần giờ này, hãy chọn bàn khác` });
            }
            tableToSet = table_id;
        }

        await db.query(
            'UPDATE reservations SET status = ?, table_id = COALESCE(?, table_id) WHERE reservation_id = ?',
            [status, tableToSet, id]
        );

        // Giải phóng bàn khi hủy hoặc no_show
        if (['no_show', 'cancelled'].includes(status) && r.table_id) {
            await db.query(
                'UPDATE tables SET status = "available" WHERE table_id = ? AND status = "reserved"',
                [r.table_id]
            );
        }

        res.json({ message: 'Cập nhật đơn đặt bàn thành công!' });
    } catch (error) {
        console.error('LỖI CẬP NHẬT ĐẶT BÀN:', error);
        res.status(500).json({ error: 'Lỗi cập nhật trạng thái đặt bàn' });
    }
};

// 4. Khách đã đến: xếp khách vào bàn, bàn chuyển sang "Đang dùng"
exports.checkInReservation = async (req, res) => {
    const { id } = req.params;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [rows] = await connection.query('SELECT * FROM reservations WHERE reservation_id = ? FOR UPDATE', [id]);
        if (rows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: 'Không tìm thấy đơn đặt bàn' });
        }
        const r = rows[0];
        if (r.status !== 'confirmed') {
            await connection.rollback();
            return res.status(400).json({ error: 'Chỉ đơn đã duyệt mới xác nhận khách đến được' });
        }

        const tableId = Number(req.body.table_id || r.table_id);
        if (!tableId) {
            await connection.rollback();
            return res.status(400).json({ error: 'Hãy chọn bàn cho khách' });
        }

        const [tbl] = await connection.query(
            'SELECT table_id, table_number, capacity FROM tables WHERE table_id = ? FOR UPDATE',
            [tableId]
        );
        if (tbl.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: 'Bàn không tồn tại' });
        }
        if (tbl[0].capacity < r.guest_count) {
            await connection.rollback();
            return res.status(400).json({ error: `${tbl[0].table_number} chỉ có ${tbl[0].capacity} chỗ, không đủ cho ${r.guest_count} khách` });
        }

        // Bàn đang có khách (đơn mở, hoặc vừa xếp khách khác ngồi) thì không xếp được
        const [[busy]] = await connection.query(
            `SELECT
               (SELECT COUNT(*) FROM orders
                 WHERE table_id = ? AND order_status NOT IN ('paid','cancelled')) AS open_orders,
               (SELECT COUNT(*) FROM reservations
                 WHERE table_id = ? AND status = 'seated' AND reservation_id != ?
                   AND checked_in_at >= NOW() - INTERVAL ${SEATED_HOURS} HOUR) AS seated_now`,
            [tableId, tableId, id]
        );
        if (Number(busy.open_orders) > 0 || Number(busy.seated_now) > 0) {
            await connection.rollback();
            return res.status(409).json({ error: `${tbl[0].table_number} đang có khách, hãy chọn bàn khác` });
        }

        // Đổi sang bàn khác thì phải không trùng lịch
        if (tableId !== r.table_id && (await findConflict(connection, tableId, r.reservation_id, r.reservation_time))) {
            await connection.rollback();
            return res.status(409).json({ error: `${tbl[0].table_number} đã có lịch khác gần giờ này, hãy chọn bàn khác` });
        }

        await connection.query(
            `UPDATE reservations SET status = 'seated', table_id = ?, checked_in_at = NOW() WHERE reservation_id = ?`,
            [tableId, id]
        );
        await connection.query(`UPDATE tables SET status = 'occupied' WHERE table_id = ?`, [tableId]);

        await connection.commit();
        res.json({ message: `Đã xếp khách vào ${tbl[0].table_number}` });
    } catch (error) {
        await connection.rollback();
        console.error('LỖI XÁC NHẬN KHÁCH ĐẾN:', error);
        res.status(500).json({ error: 'Lỗi xác nhận khách đến' });
    } finally {
        connection.release();
    }
};
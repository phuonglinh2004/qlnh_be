const db = require('../config/db');

// 1. Lấy danh sách danh mục món
exports.getCategories = async (req, res) => {
    try {
        const [categories] = await db.query('SELECT * FROM categories ORDER BY category_id ASC');
        res.json(categories);
    } catch (error) {
        console.error('LỖI LẤY DANH MỤC:', error);
        res.status(500).json({ error: 'Lỗi lấy danh mục món ăn' });
    }
};

// 2. Lấy toàn bộ danh sách món cho Admin quản lý (gồm cả món ngưng bán)
exports.getAllMenuItemsAdmin = async (req, res) => {
    try {
        const query = `
            SELECT m.*, c.category_name
            FROM menu_items m
            LEFT JOIN categories c ON m.category_id = c.category_id
            ORDER BY m.is_available DESC, c.category_name, m.name
        `;
        const [items] = await db.query(query);
        res.json(items);
    } catch (error) {
        console.error('LỖI LẤY THỰC ĐƠN QUẢN TRỊ:', error);
        res.status(500).json({ error: 'Lỗi lấy danh sách món quản trị' });
    }
};

// 3. Thêm món ăn mới (kèm cấu hình phần lớn large_price nếu có)
exports.createMenuItem = async (req, res) => {
    const {
        name,
        category_id,
        sub_category,
        price,
        large_price,
        portion_type,
        portion_desc,
        vat_rate,
        image_url,
        is_available,
    } = req.body;

    const cleanName = String(name || '').trim();
    const cleanPrice = Number(price);

    if (!cleanName) {
        return res.status(400).json({ error: 'Tên món ăn không được để trống' });
    }
    if (isNaN(cleanPrice) || cleanPrice <= 0) {
        return res.status(400).json({ error: 'Giá món ăn phải lớn hơn 0' });
    }

    const cleanLargePrice = large_price ? Number(large_price) : null;
    if (cleanLargePrice !== null && (isNaN(cleanLargePrice) || cleanLargePrice <= 0)) {
        return res.status(400).json({ error: 'Giá size lớn phải lớn hơn 0' });
    }

    const cleanVatRate = vat_rate !== undefined && vat_rate !== '' ? Number(vat_rate) : 8;
    const cleanPortionType = cleanLargePrice ? (portion_type || 'sizes') : null;
    const cleanPortionDesc = cleanLargePrice ? (portion_desc || 'Vừa / Lớn') : null;
    const cleanAvailable = is_available !== undefined ? (is_available ? 1 : 0) : 1;

    try {
        const [result] = await db.query(
            `INSERT INTO menu_items 
             (name, category_id, sub_category, price, large_price, portion_type, portion_desc, vat_rate, image_url, is_available)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                cleanName,
                category_id || null,
                sub_category ? String(sub_category).trim() : null,
                cleanPrice,
                cleanLargePrice,
                cleanPortionType,
                cleanPortionDesc,
                cleanVatRate,
                image_url ? String(image_url).trim() : null,
                cleanAvailable,
            ]
        );

        res.status(201).json({
            message: 'Thêm món ăn thành công!',
            item_id: result.insertId,
        });
    } catch (error) {
        console.error('LỖI THÊM MÓN ĂN:', error);
        res.status(500).json({ error: 'Lỗi máy chủ khi thêm món ăn' });
    }
};

// 4. Cập nhật thông tin món ăn và giá size lớn
exports.updateMenuItem = async (req, res) => {
    const { id } = req.params;
    const {
        name,
        category_id,
        sub_category,
        price,
        large_price,
        portion_type,
        portion_desc,
        vat_rate,
        image_url,
        is_available,
    } = req.body;

    const cleanName = String(name || '').trim();
    const cleanPrice = Number(price);

    if (!cleanName) {
        return res.status(400).json({ error: 'Tên món ăn không được để trống' });
    }
    if (isNaN(cleanPrice) || cleanPrice <= 0) {
        return res.status(400).json({ error: 'Giá món ăn phải lớn hơn 0' });
    }

    const cleanLargePrice = (large_price && Number(large_price) > 0) ? Number(large_price) : null;
    const cleanVatRate = vat_rate !== undefined && vat_rate !== '' ? Number(vat_rate) : 8;
    const cleanPortionType = cleanLargePrice ? (portion_type || 'sizes') : null;
    const cleanPortionDesc = cleanLargePrice ? (portion_desc || 'Vừa / Lớn') : null;
    const cleanAvailable = is_available !== undefined ? (is_available ? 1 : 0) : 1;

    try {
        const [existing] = await db.query('SELECT item_id FROM menu_items WHERE item_id = ?', [id]);
        if (existing.length === 0) {
            return res.status(404).json({ error: 'Không tìm thấy món ăn' });
        }

        await db.query(
            `UPDATE menu_items SET
                name = ?,
                category_id = ?,
                sub_category = ?,
                price = ?,
                large_price = ?,
                portion_type = ?,
                portion_desc = ?,
                vat_rate = ?,
                image_url = ?,
                is_available = ?
             WHERE item_id = ?`,
            [
                cleanName,
                category_id || null,
                sub_category ? String(sub_category).trim() : null,
                cleanPrice,
                cleanLargePrice,
                cleanPortionType,
                cleanPortionDesc,
                cleanVatRate,
                image_url ? String(image_url).trim() : null,
                cleanAvailable,
                id,
            ]
        );

        res.json({ message: 'Cập nhật món ăn thành công!' });
    } catch (error) {
        console.error('LỖI CẬP NHẬT MÓN ĂN:', error);
        res.status(500).json({ error: 'Lỗi máy chủ khi cập nhật món ăn' });
    }
};

// 5. Xóa món ăn (Kiểm tra lịch sử hóa đơn để soft-delete an toàn)
exports.deleteMenuItem = async (req, res) => {
    const { id } = req.params;

    try {
        const [existing] = await db.query('SELECT name FROM menu_items WHERE item_id = ?', [id]);
        if (existing.length === 0) {
            return res.status(404).json({ error: 'Không tìm thấy món ăn' });
        }

        // Kiểm tra xem món đã từng được đặt trong đơn hàng nào chưa
        const [orders] = await db.query('SELECT order_item_id FROM order_items WHERE item_id = ? LIMIT 1', [id]);
        if (orders.length > 0) {
            // Đã có trong lịch sử đơn hàng -> Chuyển sang ngưng bán (soft delete) để bảo toàn dữ liệu tài chính
            await db.query('UPDATE menu_items SET is_available = 0 WHERE item_id = ?', [id]);
            return res.json({
                message: `Món "${existing[0].name}" đã có trong lịch sử hóa đơn nên được chuyển sang trạng thái "Ngưng bán" thay vì xóa vĩnh viễn.`,
                is_soft_delete: true,
            });
        }

        // Chưa từng được đặt trong đơn hàng nào -> Xóa an toàn (menu_recipes sẽ tự cascade)
        await db.query('DELETE FROM menu_items WHERE item_id = ?', [id]);
        res.json({ message: `Đã xóa hoàn toàn món "${existing[0].name}" khỏi thực đơn!` });
    } catch (error) {
        console.error('LỖI XÓA MÓN ĂN:', error);
        res.status(500).json({ error: 'Lỗi máy chủ khi xóa món ăn' });
    }
};


// TOGGLE NHANH: Bật/tắt trạng thái còn món (Bếp báo hết / Mở lại)
exports.toggleAvailability = async (req, res) => {
    const { id } = req.params;
    try {
        const [rows] = await db.query('SELECT item_id, name, is_available FROM menu_items WHERE item_id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy món' });
        const newVal = rows[0].is_available ? 0 : 1;
        await db.query('UPDATE menu_items SET is_available = ? WHERE item_id = ?', [newVal, id]);
        res.json({
            message: newVal ? `Đã mở lại "${rows[0].name}"` : `Đã báo hết "${rows[0].name}"`,
            item_id: rows[0].item_id,
            is_available: newVal
        });
    } catch (error) {
        console.error('LỖI TOGGLE MÓN:', error);
        res.status(500).json({ error: 'Lỗi cập nhật trạng thái món' });
    }
};

// 6. Upload ảnh món ăn từ máy tính vào thư mục src/assets của Frontend
const fs = require('fs');
const path = require('path');

exports.uploadMenuImage = async (req, res) => {
    try {
        const { fileName, dataUrl } = req.body;
        if (!dataUrl || typeof dataUrl !== 'string') {
            return res.status(400).json({ error: 'Thiếu dữ liệu ảnh' });
        }

        const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
        if (!match) {
            return res.status(400).json({ error: 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ PNG, JPG, WEBP, GIF)' });
        }

        const extFromMime = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
        const base64Data = match[2];

        // Tạo tên file an toàn (không dấu, không khoảng trắng)
        const rawBase = path.basename(fileName || 'mon-an', path.extname(fileName || ''));
        const cleanBase = rawBase
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9-_]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase() || 'mon-an';

        const assetsDir = path.resolve(__dirname, '../../quanlynhahang-fe/src/assets');
        if (!fs.existsSync(assetsDir)) {
            fs.mkdirSync(assetsDir, { recursive: true });
        }

        let finalName = `${cleanBase}.${extFromMime}`;
        if (fs.existsSync(path.join(assetsDir, finalName))) {
            finalName = `${cleanBase}-${Date.now()}.${extFromMime}`;
        }

        fs.writeFileSync(path.join(assetsDir, finalName), Buffer.from(base64Data, 'base64'));
        res.json({ filename: finalName, message: 'Tải ảnh lên thành công' });
    } catch (error) {
        console.error('LỖI UPLOAD ẢNH:', error);
        res.status(500).json({ error: 'Lỗi lưu file ảnh trên máy chủ' });
    }
};

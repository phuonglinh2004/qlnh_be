const db = require('../config/db');

// GET /admin/dashboard/charts?days=7|30|90
// Trả về doanh thu theo ngày, top món bán chạy và cơ cấu thanh toán cho Dashboard
exports.getDashboardCharts = async (req, res) => {
    const requested = Number(req.query.days);
    const days = [7, 30, 90].includes(requested) ? requested : 7;

    try {
        // Lấy "hôm nay" theo giờ của database để các ngày không bị lệch múi giờ
        const [[{ today }]] = await db.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today");

        // 1. Doanh thu theo ngày
        const [dayRows] = await db.query(
            `SELECT DATE_FORMAT(paid_at, '%Y-%m-%d') AS d, SUM(amount) AS revenue, COUNT(*) AS orders
             FROM payments
             WHERE paid_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
             GROUP BY d`,
            [days - 1]
        );
        const byDate = new Map(dayRows.map((r) => [r.d, r]));

        const base = new Date(`${today}T00:00:00Z`);
        const revenueByDay = [];
        for (let i = days - 1; i >= 0; i--) {
            const dt = new Date(base);
            dt.setUTCDate(dt.getUTCDate() - i);
            const key = dt.toISOString().slice(0, 10);
            const r = byDate.get(key);
            revenueByDay.push({ date: key, revenue: Number(r?.revenue || 0), orders: Number(r?.orders || 0) });
        }

        // 2. Top 5 món bán chạy (chỉ tính đơn đã thanh toán, bỏ món đã hủy)
        const [topItems] = await db.query(
            `SELECT m.name, SUM(oi.quantity) AS quantity, SUM(oi.quantity * oi.item_price) AS revenue
             FROM order_items oi
             JOIN orders o ON o.order_id = oi.order_id
             JOIN payments p ON p.order_id = o.order_id
             JOIN menu_items m ON m.item_id = oi.item_id
             WHERE oi.item_status != 'cancelled'
               AND p.paid_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
             GROUP BY m.item_id, m.name
             ORDER BY quantity DESC
             LIMIT 5`,
            [days - 1]
        );

        // 3. Cơ cấu hình thức thanh toán
        const [byMethod] = await db.query(
            `SELECT payment_method AS method, SUM(amount) AS total, COUNT(*) AS count
             FROM payments
             WHERE paid_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
             GROUP BY payment_method`,
            [days - 1]
        );

        res.json({
            days,
            todayRevenue: revenueByDay[revenueByDay.length - 1].revenue,
            periodRevenue: revenueByDay.reduce((s, d) => s + d.revenue, 0),
            revenueByDay,
            topItems: topItems.map((t) => ({ name: t.name, quantity: Number(t.quantity), revenue: Number(t.revenue) })),
            byMethod: byMethod.map((m) => ({ method: m.method, total: Number(m.total), count: Number(m.count) })),
        });
    } catch (error) {
        console.error('LỖI BIỂU ĐỒ DASHBOARD:', error);
        res.status(500).json({ error: 'Lỗi lấy dữ liệu biểu đồ' });
    }
};

// GET /admin/dashboard/item-sales?preset=today|yesterday|7days|30days|all&startDate=...&endDate=...
// Thống kê chi tiết sản lượng tất cả món ăn bán được theo ngày hoặc khoảng ngày
exports.getItemSalesByDate = async (req, res) => {
    let { date, startDate, endDate, preset } = req.query;

    try {
        const [[{ today, yesterday }]] = await db.query(
            "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today, DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '%Y-%m-%d') AS yesterday"
        );

        if (preset === 'today') {
            startDate = today;
            endDate = today;
        } else if (preset === 'yesterday') {
            startDate = yesterday;
            endDate = yesterday;
        } else if (preset === '7days') {
            const [[{ start }]] = await db.query("SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), '%Y-%m-%d') AS start");
            startDate = start;
            endDate = today;
        } else if (preset === '30days') {
            const [[{ start }]] = await db.query("SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 29 DAY), '%Y-%m-%d') AS start");
            startDate = start;
            endDate = today;
        } else if (preset === 'all') {
            startDate = '2020-01-01';
            endDate = '2035-12-31';
        } else if (date) {
            startDate = date;
            endDate = date;
        } else if (!startDate) {
            startDate = today;
            endDate = today;
        } else if (!endDate) {
            endDate = startDate;
        }

        const [rows] = await db.query(`
            SELECT 
                m.item_id,
                m.name AS item_name,
                COALESCE(c.category_name, 'Khác') AS category_name,
                m.price,
                COALESCE(sales.quantity_sold, 0) AS quantity_sold,
                COALESCE(sales.total_revenue, 0) AS total_revenue
            FROM menu_items m
            LEFT JOIN categories c ON m.category_id = c.category_id
            LEFT JOIN (
                SELECT 
                    oi.item_id,
                    SUM(oi.quantity) AS quantity_sold,
                    SUM(oi.quantity * oi.item_price) AS total_revenue
                FROM order_items oi
                JOIN orders o ON o.order_id = oi.order_id
                JOIN payments p ON p.order_id = o.order_id
                WHERE oi.item_status != 'cancelled'
                  AND DATE(p.paid_at) >= ? AND DATE(p.paid_at) <= ?
                GROUP BY oi.item_id
            ) sales ON m.item_id = sales.item_id
            ORDER BY quantity_sold DESC, total_revenue DESC, m.name ASC
        `, [startDate, endDate]);

        const items = rows.map(r => ({
            item_id: r.item_id,
            item_name: r.item_name,
            category_name: r.category_name,
            price: Number(r.price),
            quantity_sold: Number(r.quantity_sold),
            total_revenue: Number(r.total_revenue)
        }));

        const totalDishesSold = items.reduce((sum, i) => sum + i.quantity_sold, 0);
        const totalRevenueFromDishes = items.reduce((sum, i) => sum + i.total_revenue, 0);
        const distinctDishesSold = items.filter(i => i.quantity_sold > 0).length;
        const unsoldDishesCount = items.filter(i => i.quantity_sold === 0).length;

        res.json({
            preset: preset || 'custom',
            startDate,
            endDate,
            today,
            totalDishesSold,
            totalRevenueFromDishes,
            distinctDishesSold,
            unsoldDishesCount,
            items
        });
    } catch (error) {
        console.error('LỖI LẤY SẢN LƯỢNG MÓN BÁN:', error);
        res.status(500).json({ error: 'Lỗi lấy thống kê sản lượng món ăn' });
    }
};


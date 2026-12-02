const ExcelJS = require('exceljs');
const db = require('../config/db');

exports.exportMonthlyReport = async (req, res) => {
    const { month, year } = req.query;
    if (!month || !year) return res.status(400).json({ error: 'Vui lòng chọn tháng và năm' });

    try {
        const startDate = `${year}-${month}-01`;
        const endDate = new Date(year, month, 0).toISOString().split('T')[0];

        // 1. Tổng doanh thu trong tháng
        const [revenueResult] = await db.query(
            'SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE DATE(paid_at) BETWEEN ? AND ?',
            [startDate, endDate]
        );
        const totalRevenue = Number(revenueResult[0].total);

        // 2. Tổng chi phí nhập kho trong tháng
        const [costResult] = await db.query(
            'SELECT COALESCE(SUM(total_cost), 0) as total FROM purchase_orders WHERE DATE(created_at) BETWEEN ? AND ?',
            [startDate, endDate]
        );
        const totalCost = Number(costResult[0].total);

        // 3. Lợi nhuận ròng
        const netProfit = totalRevenue - totalCost;

        // 4. Chi tiết doanh thu từng ngày
        const [dailyRevenue] = await db.query(`
            SELECT DATE(paid_at) as date, SUM(amount) as revenue
            FROM payments WHERE DATE(paid_at) BETWEEN ? AND ?
            GROUP BY DATE(paid_at) ORDER BY date
        `, [startDate, endDate]);

        // 5. Chi tiết nhập kho từng ngày
        const [dailyCost] = await db.query(`
            SELECT DATE(created_at) as date, SUM(total_cost) as cost
            FROM purchase_orders WHERE DATE(created_at) BETWEEN ? AND ?
            GROUP BY DATE(created_at) ORDER BY date
        `, [startDate, endDate]);

        // 6. Tạo Excel
        const workbook = new ExcelJS.Workbook();

        const summarySheet = workbook.addWorksheet('Tổng quan tháng');
        summarySheet.columns = [
            { header: 'Chỉ số', key: 'metric', width: 30 },
            { header: 'Giá trị (VNĐ)', key: 'value', width: 20, style: { numFmt: '#,##0' } }
        ];
        summarySheet.getRow(1).font = { bold: true };
        summarySheet.addRow({ metric: 'Tháng báo cáo', value: `${month}/${year}` });
        summarySheet.addRow({ metric: 'Tổng Doanh Thu', value: totalRevenue });
        summarySheet.addRow({ metric: 'Tổng Chi Phí Nhập Kho', value: totalCost });
        const profitRow = summarySheet.addRow({ metric: 'LỢI NHUẬN RÒNG', value: netProfit });
        profitRow.font = { bold: true, size: 14, color: { argb: netProfit >= 0 ? 'FF008000' : 'FFFF0000' } };

        const detailSheet = workbook.addWorksheet('Chi tiết theo ngày');
        detailSheet.columns = [
            { header: 'Ngày', key: 'date', width: 15 },
            { header: 'Doanh Thu', key: 'revenue', width: 18, style: { numFmt: '#,##0' } },
            { header: 'Chi Phí Nhập Kho', key: 'cost', width: 18, style: { numFmt: '#,##0' } },
            { header: 'Lãi/Lỗ Ngày', key: 'profit', width: 18, style: { numFmt: '#,##0' } }
        ];
        detailSheet.getRow(1).font = { bold: true };

        const allDates = new Set([...dailyRevenue.map(r => r.date.toISOString().split('T')[0]), ...dailyCost.map(c => c.date.toISOString().split('T')[0])]);
        const sortedDates = Array.from(allDates).sort();

        sortedDates.forEach(dateStr => {
            const rev = dailyRevenue.find(r => r.date.toISOString().split('T')[0] === dateStr)?.revenue || 0;
            const cost = dailyCost.find(c => c.date.toISOString().split('T')[0] === dateStr)?.cost || 0;
            detailSheet.addRow({ date: dateStr, revenue: Number(rev), cost: Number(cost), profit: Number(rev) - Number(cost) });
        });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="BaoCao_Thang_${month}_${year}.xlsx"`);
        await workbook.xlsx.write(res);
        res.end();

    } catch (error) {
        console.log("LỖI XUẤT BÁO CÁO THÁNG:", error);
        res.status(500).json({ error: 'Lỗi xuất báo cáo', details: error.message });
    }
};

// GET /admin/reports/daily-items/excel?date=YYYY-MM-DD hoặc ?startDate=...&endDate=...
exports.exportDailyItemSalesReport = async (req, res) => {
    let { startDate, endDate, date } = req.query;
    if (date) {
        startDate = date;
        endDate = date;
    }
    if (!startDate) {
        startDate = new Date().toISOString().split('T')[0];
    }
    if (!endDate) {
        endDate = startDate;
    }

    try {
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

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Sản lượng món bán');

        // Tiêu đề
        sheet.mergeCells('A1:F1');
        const titleCell = sheet.getCell('A1');
        titleCell.value = `BÁO CÁO SẢN LƯỢNG MÓN BÁN (${startDate === endDate ? startDate : `${startDate} đến ${endDate}`})`;
        titleCell.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF1E3A8A' } };
        titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
        sheet.getRow(1).height = 32;

        // Header bảng
        const headerRow = sheet.getRow(3);
        headerRow.values = ['STT', 'Tên Món Ăn', 'Danh Mục', 'Đơn Giá (VNĐ)', 'Số Lượng Đã Bán', 'Thành Tiền (VNĐ)'];
        headerRow.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.eachCell((cell) => {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });
        headerRow.height = 25;

        sheet.columns = [
            { key: 'stt', width: 8 },
            { key: 'item_name', width: 32 },
            { key: 'category_name', width: 20 },
            { key: 'price', width: 18, style: { numFmt: '#,##0' } },
            { key: 'quantity_sold', width: 18, style: { numFmt: '#,##0' } },
            { key: 'total_revenue', width: 22, style: { numFmt: '#,##0' } }
        ];

        let totalQty = 0;
        let totalRev = 0;

        rows.forEach((r, idx) => {
            const qty = Number(r.quantity_sold);
            const rev = Number(r.total_revenue);
            totalQty += qty;
            totalRev += rev;

            const row = sheet.addRow({
                stt: idx + 1,
                item_name: r.item_name,
                category_name: r.category_name,
                price: Number(r.price),
                quantity_sold: qty,
                total_revenue: rev
            });

            if (qty > 0) {
                row.getCell(5).font = { bold: true, color: { argb: 'FF059669' } };
                row.getCell(6).font = { bold: true, color: { argb: 'FF2563EB' } };
            } else {
                row.getCell(5).font = { color: { argb: 'FF9CA3AF' } };
                row.getCell(6).font = { color: { argb: 'FF9CA3AF' } };
            }
        });

        const totalRow = sheet.addRow({
            stt: '',
            item_name: 'TỔNG CỘNG',
            category_name: '',
            price: '',
            quantity_sold: totalQty,
            total_revenue: totalRev
        });
        totalRow.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FFDC2626' } };
        totalRow.height = 26;

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="SanLuong_Mon_${startDate}.xlsx"`);
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('LỖI XUẤT EXCEL MÓN BÁN:', error);
        res.status(500).json({ error: 'Lỗi xuất báo cáo món bán' });
    }
};

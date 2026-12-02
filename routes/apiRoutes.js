const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const orderController = require('../controllers/orderController');
const staffController = require('../controllers/staffController');
const shiftController = require('../controllers/shiftController');
const inventoryController = require('../controllers/inventoryController');
const reportController = require('../controllers/reportController');
const reservationController = require('../controllers/reservationController');
const statsController = require('../controllers/statsController');
const customerController = require('../controllers/customerController');
const menuController = require('../controllers/menuController');
const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

// Nhóm quyền dùng lại nhiều lần
const adminOnly = [verifyToken, checkRole(['admin'])];
const frontDesk = [verifyToken, checkRole(['admin', 'waiter', 'cashier'])]; // khớp với App.jsx
const kitchenAccess = [verifyToken, checkRole(['admin', 'kitchen'])];

// ========== ĐĂNG NHẬP ==========
router.post('/auth/login', authController.login);
router.put('/auth/change-password', verifyToken, staffController.changeMyPassword); // nhân viên tự đổi mật khẩu

// ========== THỰC ĐƠN (XEM & QUẢN LÝ CRUD + SIZE LỚN) ==========
router.get('/menu', verifyToken, orderController.getAllMenuItems);
router.get('/menu/public', orderController.getPublicMenu);               // khách xem thực đơn, không cần đăng nhập
router.get('/categories', menuController.getCategories);                // lấy danh mục món ăn
router.get('/admin/menu', ...kitchenAccess, menuController.getAllMenuItemsAdmin); // admin và bếp xem toàn bộ món
router.post('/admin/menu', ...adminOnly, menuController.createMenuItem);      // thêm món mới
router.put('/admin/menu/:id', ...adminOnly, menuController.updateMenuItem);   // sửa món & giá size lớn
router.delete('/admin/menu/:id', ...adminOnly, menuController.deleteMenuItem);// xóa món / chuyển ngưng bán
router.put('/admin/menu/:id/toggle', ...kitchenAccess, menuController.toggleAvailability); // bật/tắt còn món/hết món
router.post('/admin/upload-image', ...adminOnly, menuController.uploadMenuImage); // upload ảnh món từ máy vào src/assets

// ========== GỌI MÓN & THANH TOÁN ==========
router.post('/orders', verifyToken, orderController.createOrder);
router.get('/orders/:orderId/qr', verifyToken, orderController.getPaymentQR);
router.get('/tables/public', customerController.getPublicTables);          // khách chọn bàn khi chưa quét QR
router.post('/orders/public', orderController.createPublicOrder);        // khách gọi món, không cần đăng nhập
router.get('/kitchen/orders', verifyToken, orderController.getKitchenOrders);
router.put('/kitchen/items/:orderItemId', verifyToken, orderController.updateItemStatus);
router.get('/tables/:tableId/bill', verifyToken, orderController.getTableBill);
router.post('/checkout', verifyToken, orderController.checkoutTable);
router.get('/billing/tables', verifyToken, orderController.getBillingTables);
router.get('/billing/table/:tableId', verifyToken, orderController.getTableBillingDetails);
router.post('/billing/table/:tableId/customer', ...frontDesk, customerController.attachCustomerToTable); // gắn khách bằng SĐT
router.post('/billing/checkout', verifyToken, orderController.checkoutBilling);
router.post('/momo/create', verifyToken, orderController.createMomoPayment);
router.post('/momo/check-status', verifyToken, orderController.checkMomoPaymentStatus);
router.put('/billing/items/:orderItemId/cancel', verifyToken, orderController.cancelOrderItem);

// ========== NHÂN SỰ (CHỈ ADMIN) ==========
router.get('/staff', ...adminOnly, staffController.getAllStaff);
router.post('/staff', ...adminOnly, staffController.createStaff);
router.put('/staff/:id/toggle', ...adminOnly, staffController.toggleStaffStatus);
router.put('/staff/:id/password', ...adminOnly, staffController.resetStaffPassword); // admin đặt lại mật khẩu

// ========== KHÁCH HÀNG ==========
router.post('/customer/register', orderController.registerCustomer);
router.post('/customer/login', orderController.loginCustomer);
router.get('/vouchers', verifyToken, orderController.getActiveVouchers); // thu ngân dùng khi thanh toán

// ========== QUẢNG CÁO ==========
router.get('/settings/marquee', orderController.getMarqueeText);                       // ai cũng xem được
router.put('/admin/settings/marquee', ...adminOnly, orderController.updateMarqueeText); // chỉ admin sửa

// ========== VOUCHER (CHỈ ADMIN) ==========
router.get('/admin/vouchers', ...adminOnly, orderController.getAllVouchers);
router.post('/admin/vouchers', ...adminOnly, orderController.createVoucher);

// ========== CA LÀM VIỆC ==========
router.post('/shifts/open', verifyToken, shiftController.openShift);
router.get('/shifts/current/:user_id', verifyToken, shiftController.getCurrentShift);
router.get('/shifts/history', verifyToken, shiftController.getShiftHistory); // admin xem tất cả, nhân viên xem ca của mình
router.post('/shifts/close', verifyToken, shiftController.closeShift);
router.put('/tables/transfer', ...frontDesk, orderController.transferTable); // chuyển bàn
router.put('/tables/merge', ...frontDesk, orderController.mergeTables);       // gộp bàn
router.put('/tables/request-payment', verifyToken, shiftController.requestPayment);

// ==========================================
// ========== QUẢN LÝ KHO (CHỈ ADMIN) ==========
// ==========================================

// --- 1. NGUYÊN LIỆU (CRUD) ---
router.get('/inventory', ...adminOnly, inventoryController.getAllIngredients);
router.post('/inventory', ...adminOnly, inventoryController.createIngredient);
router.put('/inventory/:id', ...adminOnly, inventoryController.updateIngredient);
router.delete('/inventory/:id', ...adminOnly, inventoryController.deleteIngredient);
router.post('/inventory/import', ...adminOnly, inventoryController.importStock);

// --- 2. CÔNG THỨC ĐỊNH LƯỢNG (BOM) ---
router.get('/inventory/recipes', ...adminOnly, inventoryController.getAllRecipes);
router.post('/inventory/recipes', ...adminOnly, inventoryController.createRecipe);
router.delete('/inventory/recipes/:recipeId', ...adminOnly, inventoryController.deleteRecipe);

// --- 3. NHÀ CUNG CẤP & PHIẾU NHẬP KHO ---
router.get('/admin/suppliers', ...adminOnly, inventoryController.getAllSuppliers);
router.post('/admin/suppliers', ...adminOnly, inventoryController.createSupplier);
router.post('/admin/purchase-orders', ...adminOnly, inventoryController.createPurchaseOrder);
router.get('/admin/purchase-orders', ...adminOnly, inventoryController.getPurchaseHistory);

// --- 4. CHI TIẾT PHIẾU NHẬP ---
router.get('/admin/purchase-orders/:poId', ...adminOnly, inventoryController.getPurchaseOrderDetail);

// ==========================================
// ========== BÁO CÁO & THỐNG KÊ ==========
// ==========================================
router.get('/admin/reports/monthly', ...adminOnly, reportController.exportMonthlyReport);
router.get('/admin/dashboard/stats', ...adminOnly, orderController.getDashboardStats);
router.get('/admin/dashboard/charts', ...adminOnly, statsController.getDashboardCharts);
router.get('/admin/dashboard/item-sales', ...adminOnly, statsController.getItemSalesByDate);
router.get('/orders/active', verifyToken, orderController.getActiveOrders);
router.get('/orders/detail/:orderId', verifyToken, orderController.getOrderDetail);

// ========== ĐẶT BÀN TRƯỚC ==========
router.post('/reservations', reservationController.createReservation); // khách đặt, không cần đăng nhập
router.get('/admin/reservations', ...frontDesk, reservationController.getAllReservations);
router.put('/admin/reservations/:id/status', ...frontDesk, reservationController.updateReservationStatus);
router.put('/admin/reservations/:id/checkin', ...frontDesk, reservationController.checkInReservation); // khách đã đến

module.exports = router;

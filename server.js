// const express = require('express');
// const cors = require('cors');
// const http = require('http');
// const { Server } = require('socket.io');
// const db = require('./config/db');
// const apiRoutes = require('./routes/apiRoutes');
// require('dotenv').config();
//
// const app = express();
// const server = http.createServer(app);
// const io = new Server(server, { cors: { origin: '*' } });
//
// app.set('socketio', io);
//
// app.use(cors());
// app.use(express.json({ limit: '10mb' }));
//
// app.use('/api', apiRoutes);
//
// app.get('/', (req, res) => res.send('Backend đang chạy!'));
//
// // Socket.IO (Dùng cho bếp)
// io.on('connection', (socket) => {
//     console.log('Client kết nối:', socket.id);
// });
//
// // Test API Bếp báo xong món
// app.post('/api/kitchen/done/:orderItemId', async (req, res) => {
//     try {
//         await db.query('UPDATE order_items SET item_status = "served" WHERE order_item_id = ?', [req.params.orderItemId]);
//         io.emit('item_ready', { orderItemId: req.params.orderItemId });
//         res.json({ message: 'Đã báo phục vụ' });
//     } catch (error) {
//         res.status(500).json(error);
//     }
// });
//
// const PORT = process.env.PORT || 5000;
// server.listen(PORT, () => console.log(`Server Backend chạy tại http://localhost:${PORT}`));

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const apiRoutes = require('./routes/apiRoutes');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.set('socketio', io);

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.use('/api', apiRoutes);

app.get('/', (req, res) => res.send('Backend đang chạy!'));

// ==========================================
// SOCKET.IO
// ==========================================

// Các yêu cầu khách được phép gửi (phải khớp SERVICE_OPTIONS trong CustomerOrder.jsx)
const SERVICE_TYPES = [
    'Thêm nước đá', 'Chén dĩa / Đũa muỗng', 'Châm thêm nước lẩu',
    'Khăn lạnh', 'Nhân viên hỗ trợ', 'Yêu cầu tính tiền',
];
const SPAM_WINDOW_MS = 10000; // cùng một bàn, cùng một yêu cầu: tối đa 1 lần / 10 giây

io.on('connection', (socket) => {
    console.log('Client kết nối:', socket.id);

    // Nhân viên đã đăng nhập gửi token để vào phòng "staff" và nhận thông báo gọi phục vụ
    socket.on('join_staff', (token) => {
        try {
            jwt.verify(token, process.env.JWT_SECRET);
            socket.join('staff');
        } catch (err) {
            // token sai hoặc hết hạn: bỏ qua
        }
    });

    // Khách (không cần đăng nhập) bấm nút "Gọi phục vụ"
    socket.on('call_service', (data = {}) => {
        const table = String(data.table_number || '').trim().slice(0, 30);
        const type = String(data.type || '').trim();
        if (!table || !SERVICE_TYPES.includes(type)) return; // bỏ dữ liệu lạ

        const now = Date.now();
        const key = `${table}|${type}`;
        socket.data.lastCalls = socket.data.lastCalls || {};
        if (now - (socket.data.lastCalls[key] || 0) < SPAM_WINDOW_MS) return; // chống bấm liên tục
        socket.data.lastCalls[key] = now;

        io.to('staff').emit('service_called', {
            id: `${now}-${socket.id}`,
            table_number: table,
            type,
            time: new Date(now).toISOString(),
        });
    });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server Backend chạy tại http://localhost:${PORT}`));
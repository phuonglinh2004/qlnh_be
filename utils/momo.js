const crypto = require('crypto');
const https = require('https');

// Cấu hình MoMo API v2 Sandbox (Môi trường thử nghiệm chính thức của MoMo)
const MOMO_CONFIG = {
    partnerCode: process.env.MOMO_PARTNER_CODE || 'MOMOBKUN20180529',
    accessKey: process.env.MOMO_ACCESS_KEY || 'klm05TvNBzhg7h7j',
    secretKey: process.env.MOMO_SECRET_KEY || 'at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa',
    hostname: 'test-payment.momo.vn',
    createPath: '/v2/gateway/api/create',
    queryPath: '/v2/gateway/api/query'
};

/**
 * Tạo yêu cầu thanh toán MoMo v2
 */
function createMomoPayment({ amount, orderId, orderInfo, redirectUrl, ipnUrl }) {
    return new Promise((resolve, reject) => {
        const { partnerCode, accessKey, secretKey, hostname, createPath } = MOMO_CONFIG;
        const requestId = orderId || (partnerCode + Date.now());
        const strOrderId = String(orderId || requestId);
        const strAmount = String(Math.round(amount));
        const strOrderInfo = orderInfo || `Thanh toan don hang ${strOrderId}`;
        const strRedirectUrl = redirectUrl || 'http://localhost:5173/billing';
        const strIpnUrl = ipnUrl || 'https://webhook.site/test';
        const extraData = '';
        const requestType = 'captureWallet';

        // Tạo chữ ký SHA256 theo thứ tự alphabet bắt buộc của MoMo v2
        const rawSignature = 
            `accessKey=${accessKey}` +
            `&amount=${strAmount}` +
            `&extraData=${extraData}` +
            `&ipnUrl=${strIpnUrl}` +
            `&orderId=${strOrderId}` +
            `&orderInfo=${strOrderInfo}` +
            `&partnerCode=${partnerCode}` +
            `&redirectUrl=${strRedirectUrl}` +
            `&requestId=${requestId}` +
            `&requestType=${requestType}`;

        const signature = crypto.createHmac('sha256', secretKey).update(rawSignature).digest('hex');

        const requestBody = JSON.stringify({
            partnerCode,
            accessKey,
            requestId,
            amount: strAmount,
            orderId: strOrderId,
            orderInfo: strOrderInfo,
            redirectUrl: strRedirectUrl,
            ipnUrl: strIpnUrl,
            extraData,
            requestType,
            signature,
            lang: 'vi'
        });

        const options = {
            hostname,
            port: 443,
            path: createPath,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestBody)
            }
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    resolve({
                        resultCode: parsed.resultCode,
                        message: parsed.message,
                        payUrl: parsed.payUrl,
                        deeplink: parsed.deeplink,
                        qrCodeUrl: parsed.qrCodeUrl,
                        orderId: strOrderId,
                        requestId,
                        amount: Number(strAmount)
                    });
                } catch (err) {
                    reject(new Error('Lỗi phân tích phản hồi từ MoMo: ' + data));
                }
            });
        });

        req.on('error', (err) => {
            reject(err);
        });

        req.write(requestBody);
        req.end();
    });
}

/**
 * Kiểm tra trạng thái giao dịch MoMo v2
 */
function queryMomoPayment({ orderId, requestId }) {
    return new Promise((resolve, reject) => {
        const { partnerCode, accessKey, secretKey, hostname, queryPath } = MOMO_CONFIG;
        const strOrderId = String(orderId);
        const strRequestId = String(requestId || orderId);

        const rawSignature = 
            `accessKey=${accessKey}` +
            `&orderId=${strOrderId}` +
            `&partnerCode=${partnerCode}` +
            `&requestId=${strRequestId}`;

        const signature = crypto.createHmac('sha256', secretKey).update(rawSignature).digest('hex');

        const requestBody = JSON.stringify({
            partnerCode,
            requestId: strRequestId,
            orderId: strOrderId,
            signature,
            lang: 'vi'
        });

        const options = {
            hostname,
            port: 443,
            path: queryPath,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestBody)
            }
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    resolve({
                        resultCode: parsed.resultCode, // 0: Thành công, 1000: Chờ thanh toán, khác: Thất bại
                        message: parsed.message,
                        amount: parsed.amount,
                        transId: parsed.transId,
                        orderId: parsed.orderId
                    });
                } catch (err) {
                    reject(new Error('Lỗi phân tích phản hồi tra cứu MoMo: ' + data));
                }
            });
        });

        req.on('error', (err) => {
            reject(err);
        });

        req.write(requestBody);
        req.end();
    });
}

module.exports = {
    createMomoPayment,
    queryMomoPayment
};

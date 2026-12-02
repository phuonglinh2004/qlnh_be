// Chuẩn hóa số điện thoại để "SĐT" luôn là một chìa khóa duy nhất cho khách
// "0703 249 845", "+84 703 249 845", "0703.249.845" -> "0703249845"
exports.normalizePhone = (value) => {
    let p = String(value || '').replace(/\D/g, '');
    if (p.startsWith('84') && p.length === 11) p = '0' + p.slice(2);
    return p;
};

// Số di động / bàn của Việt Nam: 10 chữ số, bắt đầu bằng 0
exports.isValidPhone = (p) => /^0\d{9}$/.test(p);
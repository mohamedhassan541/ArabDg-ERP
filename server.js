const express = require('express');
const cors = require('cors');
const pool = require('./db');
const PDFDocument = require('pdfkit');

const app = express();
app.use(cors());
app.use(express.json());

// API جلب العملات
app.get('/api/currencies', async (req, res) => {
    try {
        const currencies = await pool.query(`
            SELECT c.id, c.code, c.name, e.rate_to_egp 
            FROM currencies c 
            JOIN exchange_rates e ON c.id = e.currency_id 
            WHERE e.effective_date = (SELECT MAX(effective_date) FROM exchange_rates)
        `);
        res.json(currencies.rows);
    } catch (error) {
        res.status(500).json({ error: "خطأ في جلب العملات" });
    }
});

// API إصدار فاتورة
app.post('/api/invoices', async (req, res) => {
    try {
        const { client_id, project_id, amount_original, currency_id, exchange_rate } = req.body;
        const amount_base_egp = amount_original * exchange_rate;
        const invoice_number = 'INV-' + Date.now();
        const newInvoice = await pool.query(
            "INSERT INTO invoices (client_id, project_id, invoice_number, amount_original, currency_id, exchange_rate, amount_base_egp, status) VALUES ($1, $2, $3, $4, $5, $6, 'Unpaid') RETURNING *",
            [client_id, project_id, invoice_number, amount_original, currency_id, exchange_rate, amount_base_egp]
        );
        res.json(newInvoice.rows[0]);
    } catch (error) {
        res.status(500).json({ error: "خطأ في إصدار الفاتورة" });
    }
});

// API جلب العهد المفتوحة
app.get('/api/custodies/active', async (req, res) => {
    try {
        const activeCustodies = await pool.query(`
            SELECT c.id, c.remaining_balance_original, c.amount_issued_base_egp, u.name as employee_name, cur.code as currency_code
            FROM custodies c
            JOIN users u ON c.employee_id = u.id
            JOIN currencies cur ON c.currency_id = cur.id
            WHERE c.status = 'Open'
        `);
        res.json(activeCustodies.rows);
    } catch (error) {
        res.status(500).json({ error: "خطأ في جلب العهد" });
    }
});

// API مؤشرات الداش بورد
app.get('/api/dashboard/kpis', async (req, res) => {
    try {
        const revenueRes = await pool.query("SELECT COALESCE(SUM(amount_base_egp), 0) AS total FROM invoices");
        const cogsRes = await pool.query("SELECT COALESCE(SUM(total_cost_base_egp), 0) AS total FROM shootings");
        const opexRes = await pool.query("SELECT COALESCE(SUM(amount_base_egp), 0) AS total FROM fixed_expenses WHERE is_active = true");

        const totalRevenue = parseFloat(revenueRes.rows[0].total);
        const totalCOGS = parseFloat(cogsRes.rows[0].total);
        const totalOpEx = parseFloat(opexRes.rows[0].total);
        
        const netProfit = totalRevenue - totalCOGS - totalOpEx;
        const profitMargin = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : 0;

        res.json({ totalRevenue, totalCOGS, totalOpEx, netProfit, profitMargin });
    } catch (error) {
        res.status(500).json({ error: "حدث خطأ" });
    }
});

// API تحميل تقرير PDF
app.get('/api/reports/pnl-pdf', async (req, res) => {
    try {
        const revenueRes = await pool.query("SELECT COALESCE(SUM(amount_base_egp), 0) AS total FROM invoices");
        const cogsRes = await pool.query("SELECT COALESCE(SUM(total_cost_base_egp), 0) AS total FROM shootings");
        const opexRes = await pool.query("SELECT COALESCE(SUM(amount_base_egp), 0) AS total FROM fixed_expenses WHERE is_active = true");
        const totalRevenue = parseFloat(revenueRes.rows[0].total);
        const totalCOGS = parseFloat(cogsRes.rows[0].total);
        const totalOpEx = parseFloat(opexRes.rows[0].total);
        const netProfit = totalRevenue - totalCOGS - totalOpEx;

        const doc = new PDFDocument();
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename=ArabDg_PnL_Report.pdf');
        doc.pipe(res);
        doc.fontSize(20).fillColor('#00A8A8').text('ArabDg ERP - P&L Report', { align: 'center' });
        doc.moveDown(2);
        doc.fontSize(14).fillColor('#333333').text(`Total Revenue: ${totalRevenue} EGP`);
        doc.text(`(-) Direct Costs: ${totalCOGS} EGP`);
        doc.text(`(-) Operating Expenses: ${totalOpEx} EGP`);
        doc.moveDown(1);
        const profitColor = netProfit >= 0 ? '#10B981' : '#EF4444';
        doc.fontSize(18).fillColor(profitColor).text(`Net Profit: ${netProfit} EGP`);
        doc.end();
    } catch (error) {
        res.status(500).json({ error: "خطأ في إنشاء التقرير" });
    }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`🚀 ArabDg Backend Server is running on port ${PORT}`);
});
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const CATALOG = require('./public/js/categories.js');
const app = express();
const PORT = process.env.PORT || 5000;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const storage = multer.memoryStorage();
const upload = multer({ storage: storage, limits: { fileSize: 50 * 1024 * 1024 } });

app.use(compression());
app.use(cors());

// Razorpay webhook: raw body chahiye (signature check), isliye express.json se PEHLE
app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '200kb' }), async (req, res) => {
    try {
        const up = await fetch((process.env.PAYMENT_SERVICE_URL || 'http://127.0.0.1:4003') + '/payments/webhook', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-razorpay-signature': req.get('x-razorpay-signature') || '', 'x-razorpay-event-id': req.get('x-razorpay-event-id') || '' },
            body: Buffer.isBuffer(req.body) ? req.body : '',
            signal: AbortSignal.timeout(15000)
        });
        res.status(up.status).type('application/json').send(await up.text());
    } catch (e) { res.status(502).json({ message: 'Payment service band hai' }); }
});
app.use('/api', (req, res, next) => {
    if (req.method === 'GET') res.set('Cache-Control', 'no-store');
    next();
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1d' }));
app.use('/api/auth', require('./microservices/gateway/authProxy')());
app.use('/api/payments', require('./microservices/gateway/paymentProxy')());

// ===== ADMIN PROTECTION (ADMIN_KEY .env mein set ho tabhi chalega) =====
app.use('/api/admin', (req, res, next) => {
    const key = process.env.ADMIN_KEY;
    if (!key) return next();
    if (req.get('x-admin-key') === key) return next();
    res.status(401).json({ error: 'Unauthorized' });
});

mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("✅ MongoDB Connected Successfully!"))
    .catch(err => console.log("❌ DB Error:", err));

// ================= SCHEMAS =================
const Product = mongoose.model('Product', new mongoose.Schema({
    name: String, price: Number, oldPrice: Number, category: String,
    subCategory: { type: String, default: '' },
    sizes: { type: [String], default: [] },
    description: String, timerEnd: Number, deliveryDate: String,
    imageUrl: String, mediaType: { type: String, default: 'image' },
    imagePublicId: String, additionalImages: [String],
    stock: { type: Number, default: 10 }, views: { type: Number, default: 0 }
}));

const Banner = mongoose.model('Banner', new mongoose.Schema({
    imageUrl: String, mediaType: { type: String, default: 'image' },
    imagePublicId: String, type: { type: String, default: 'top' }, startTime: Date, endTime: Date
}));

const Order = mongoose.model('Order', new mongoose.Schema({
    id: String, user: String, cart: String, total: Number, address: String, utr: String, paymentProof: String,
    userId: String, paymentMethod: String, paymentStatus: { type: String, default: 'unpaid' }, razorpayPaymentId: String,
    status: { type: String, default: 'Pending Verification' },
    tracking: { type: Object, default: { "Order Placed": new Date().toLocaleString('en-IN') } },
    exactTime: { type: String, default: new Date().toLocaleString('en-IN') }
}));

const BASE_IMAGE_KEYS = [
    'offlineImg', 'profileBanner', 'supermoneyImg', 'categoryBannerImg',
    'tabWeekly', 'tabTravel', 'tabValue365', 'tabGifts',
    'iconAccount', 'iconHelp', 'iconCart'
];
const IMAGE_KEYS = Array.from(new Set(BASE_IMAGE_KEYS.concat(CATALOG.categories.map(c => c.iconKey))));

const settingsDef = {
    offlineImg: { type: String, default: "https://cdn-icons-png.flaticon.com/512/5779/5779125.png" },
    profileBanner: { type: String, default: "https://images.unsplash.com/photo-1607083206869-4c7672e72a8a?w=800" },
    supermoneyImg: { type: String, default: "" },

    dealBannerTitle: { type: String, default: "Black Friday Shopping" },
    dealBannerProductIds: { type: String, default: "" },
    keepShoppingTitle: { type: String, default: "Keep shopping for you" },
    keepShoppingProductIds: { type: String, default: "" },

    categoryBannerTitle: { type: String, default: "Fashion" },
    categoryBannerTarget: { type: String, default: "women_clothing" },

    typoEnabled: { type: Boolean, default: true },
    typoSlots: { type: [mongoose.Schema.Types.Mixed], default: [] },
    typoBanners: { type: [mongoose.Schema.Types.Mixed], default: [] }
};
IMAGE_KEYS.forEach(k => { if (!settingsDef[k]) settingsDef[k] = { type: String, default: "" }; });
const AppSettings = mongoose.model('AppSettings', new mongoose.Schema(settingsDef));

function uploadToCloudinary(fileBuffer, mimetype, isIcon = false) {
    return new Promise((resolve, reject) => {
        const isVideo = mimetype.startsWith('video');
        const options = { folder: 'indian-celebration', resource_type: isVideo ? 'video' : 'image' };
        if (!isVideo && !isIcon) { options.fetch_format = 'auto'; options.quality = 'auto:good'; options.width = 800; options.crop = 'limit'; }
        else if (isIcon) { options.fetch_format = 'auto'; options.quality = 'auto:good'; options.width = 600; options.crop = 'limit'; }
        const stream = cloudinary.uploader.upload_stream(options, (error, result) => { if (error) reject(error); else resolve(result); });
        stream.end(fileBuffer);
    });
}

function parseSizes(v) {
    if (!v) return [];
    return String(v).split(',').map(s => s.trim().slice(0, 24)).filter(Boolean).slice(0, 30);
}

function cleanSub(v) {
    const s = String(v || '').trim();
    return /^[a-z0-9_]{0,40}$/.test(s) ? s : '';
}

// ================= SETTINGS =================
app.get('/api/settings', async (req, res) => {
    try {
        let settings = await AppSettings.findOne();
        if (!settings) settings = await AppSettings.create({});
        res.json(settings);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

const settingsFields = IMAGE_KEYS.map(name => ({ name, maxCount: 1 })).concat([
    { name: 'typoImage0', maxCount: 1 }, { name: 'typoCutout0', maxCount: 1 },
    { name: 'typoImage1', maxCount: 1 }, { name: 'typoCutout1', maxCount: 1 },
    { name: 'typoImage2', maxCount: 1 }, { name: 'typoCutout2', maxCount: 1 },
    { name: 'typoHero0', maxCount: 1 }, { name: 'typoHero1', maxCount: 1 }, { name: 'typoHero2', maxCount: 1 }
]);

app.post('/api/admin/settings', upload.fields(settingsFields), async (req, res) => {
    try {
        let settings = await AppSettings.findOne();
        if (!settings) settings = new AppSettings();

        if (req.body.dealBannerTitle) settings.dealBannerTitle = req.body.dealBannerTitle;
        if (req.body.dealBannerProductIds !== undefined) settings.dealBannerProductIds = req.body.dealBannerProductIds;
        if (req.body.keepShoppingTitle) settings.keepShoppingTitle = req.body.keepShoppingTitle;
        if (req.body.keepShoppingProductIds !== undefined) settings.keepShoppingProductIds = req.body.keepShoppingProductIds;

        if (req.body.categoryBannerTitle !== undefined) {
            settings.categoryBannerTitle = String(req.body.categoryBannerTitle).trim().slice(0, 30) || 'Fashion';
        }
        if (req.body.categoryBannerTarget !== undefined) {
            const t = String(req.body.categoryBannerTarget).trim();
            if (/^[a-z0-9_]{1,40}$/.test(t)) settings.categoryBannerTarget = t;
        }

        for (const key of IMAGE_KEYS) {
            if (req.files && req.files[key]) {
                const f = req.files[key][0];
                if (!/^image\//.test(f.mimetype)) continue;
                const result = await uploadToCloudinary(f.buffer, f.mimetype, true);
                settings[key] = result.secure_url;
            }
        }

        if (req.body.typoEnabled !== undefined) settings.typoEnabled = String(req.body.typoEnabled) === 'true';
        if (req.body.typoSlots !== undefined) {
            let incoming;
            try { incoming = JSON.parse(req.body.typoSlots); } catch (e) { return res.status(400).json({ error: 'typoSlots JSON galat hai' }); }
            if (!Array.isArray(incoming)) return res.status(400).json({ error: 'typoSlots list honi chahiye' });
            const clean = (s, n = 200) => String(s == null ? '' : s).trim().slice(0, n);
            const upImage = async f => {
                if (!/^image\//.test(f.mimetype)) throw new Error('Typography banner me sirf image chalti hai');
                return (await uploadToCloudinary(f.buffer, f.mimetype, true)).secure_url;
            };
            const slots = [];
            for (let i = 0; i < 3; i++) {
                const b = incoming[i] || {};
                const old = (settings.typoSlots || [])[i] || {};
                const slot = {
                    enabled: !!b.enabled,
                    headline: clean(b.headline), tagline: clean(b.tagline),
                    highlight: /^#[0-9a-f]{6}$/i.test(String(b.highlight || '')) ? String(b.highlight) : '#2dff4f',
                    category: clean(b.category, 40), productId: clean(b.productId, 40),
                    layout: 'photo', priceText: clean(b.priceText, 60), tncText: clean(b.tncText, 80), labelText: clean(b.labelText, 20),
                    imageUrl: b.removeImage ? '' : (old.imageUrl || ''),
                    cutoutUrl: b.removeCutout ? '' : (old.cutoutUrl || ''),
                    heroUrl: b.removeHero ? '' : (old.heroUrl || '')
                };
                const fImg = req.files && req.files['typoImage' + i];
                const fCut = req.files && req.files['typoCutout' + i];
                const fHero = req.files && req.files['typoHero' + i];
                if (fImg) slot.imageUrl = await upImage(fImg[0]);
                if (fCut) slot.cutoutUrl = await upImage(fCut[0]);
                if (fHero) slot.heroUrl = await upImage(fHero[0]);
                slots.push(slot);
            }
            settings.typoSlots = slots;
            settings.typoBanners = slots.filter(s => s.enabled && s.heroUrl).map(s => {
                const o = { headline: s.headline, tagline: s.tagline, highlight: s.highlight };
                ['category', 'productId', 'imageUrl', 'cutoutUrl', 'heroUrl', 'priceText', 'tncText', 'labelText'].forEach(k => { if (s[k]) o[k] = s[k]; });
                if (s.layout === 'photo') o.layout = 'photo';
                return o;
            });
            settings.markModified('typoSlots');
            settings.markModified('typoBanners');
        }

        await settings.save();
        res.json({ success: true, settings });
    } catch (err) { console.error('SETTINGS SAVE ERROR:', err); res.status(500).json({ error: err.message }); }
});

// ================= PUBLIC GET ROUTES =================
app.get('/api/products', async (req, res) => {
    try {
        let limit = parseInt(req.query.limit);
        if (!limit || limit < 1) limit = 500;
        limit = Math.min(limit, 2000);
        res.json(await Product.find().sort({ _id: -1 }).limit(limit));
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/banners', async (req, res) => {
    try { res.json(await Banner.find().sort({ _id: -1 })); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/orders', async (req, res) => {
    try { res.json(await Order.find().sort({ _id: -1 })); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/order', async (req, res) => {
    try {
        const { user, cart, total, address, utr, paymentProof } = req.body;
        const orderId = "ORD-" + Math.floor(100000 + Math.random() * 900000);
        const newOrder = new Order({ id: orderId, user, cart, total, address, utr, paymentProof });
        await newOrder.save();
        const parsedCart = JSON.parse(cart);
        for (let item of parsedCart) { await Product.findByIdAndUpdate(item._id, { $inc: { stock: -item.qty } }); }
        res.json({ success: true, orderId: orderId });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ================= ADMIN: PRODUCTS =================
app.post('/api/admin/product', upload.array('images', 5), async (req, res) => {
    try {
        const { name, price, oldPrice, category, subCategory, description, timerHours, deliveryDate, stock } = req.body;
        let images = []; let mainMediaType = 'image';
        if (req.files && req.files.length > 0) {
            for (let i = 0; i < req.files.length; i++) {
                const file = req.files[i];
                const result = await uploadToCloudinary(file.buffer, file.mimetype, false);
                images.push({ url: result.secure_url, public_id: result.public_id });
                if (i === 0 && file.mimetype.startsWith('video')) mainMediaType = 'video';
            }
        }
        const timerEnd = (timerHours && timerHours > 0) ? Date.now() + (timerHours * 60 * 60 * 1000) : null;
        const newProduct = new Product({
            name, price, oldPrice, category,
            subCategory: cleanSub(subCategory),
            sizes: parseSizes(req.body.sizes),
            description, deliveryDate, stock,
            imageUrl: images[0]?.url, mediaType: mainMediaType, imagePublicId: images[0]?.public_id,
            additionalImages: images.slice(1).map(img => img.url), timerEnd
        });
        await newProduct.save();
        res.json({ success: true });
    } catch (err) { console.error('PRODUCT SAVE ERROR:', err); res.status(500).json({ error: err.message }); }
});

app.put('/api/admin/product/:id', upload.array('images', 5), async (req, res) => {
    try {
        const p = await Product.findById(req.params.id);
        if (!p) return res.status(404).json({ error: 'Product not found' });

        const { name, price, oldPrice, category, subCategory, description, timerHours, deliveryDate, stock } = req.body;
        if (name !== undefined) p.name = name;
        if (price !== undefined && price !== '') p.price = Number(price);
        if (oldPrice !== undefined) p.oldPrice = oldPrice === '' ? undefined : Number(oldPrice);
        if (category) p.category = category;
        if (subCategory !== undefined) p.subCategory = cleanSub(subCategory);
        if (req.body.sizes !== undefined) p.sizes = parseSizes(req.body.sizes);
        if (description !== undefined) p.description = description;
        if (deliveryDate !== undefined) p.deliveryDate = deliveryDate;
        if (stock !== undefined && stock !== '') p.stock = Number(stock);
        if (timerHours !== undefined && timerHours !== '') {
            const h = Number(timerHours);
            p.timerEnd = h > 0 ? Date.now() + h * 60 * 60 * 1000 : null;
        }

        if (req.files && req.files.length > 0) {
            const images = [];
            for (const file of req.files) {
                const result = await uploadToCloudinary(file.buffer, file.mimetype, false);
                images.push({ url: result.secure_url, public_id: result.public_id, video: file.mimetype.startsWith('video') });
            }
            if (p.imagePublicId) {
                await cloudinary.uploader.destroy(p.imagePublicId, { resource_type: p.mediaType === 'video' ? 'video' : 'image' }).catch(() => {});
            }
            p.imageUrl = images[0].url;
            p.imagePublicId = images[0].public_id;
            p.mediaType = images[0].video ? 'video' : 'image';
            p.additionalImages = images.slice(1).map(i => i.url);
        }

        await p.save();
        res.json({ success: true });
    } catch (err) { console.error('PRODUCT SAVE ERROR:', err); res.status(500).json({ error: err.message }); }
});

app.delete('/api/admin/product/:id', async (req, res) => {
    try {
        const product = await Product.findById(req.params.id);
        if (product) {
            if (product.imagePublicId) await cloudinary.uploader.destroy(product.imagePublicId, { resource_type: product.mediaType === 'video' ? 'video' : 'image' });
            await Product.findByIdAndDelete(req.params.id);
        }
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================= ADMIN: BANNERS =================
app.post('/api/admin/banner', upload.single('image'), async (req, res) => {
    try {
        const { type } = req.body;
        if (!req.file) return res.status(400).json({ error: "No file provided" });
        const result = await uploadToCloudinary(req.file.buffer, req.file.mimetype, false);
        const mediaType = req.file.mimetype.startsWith('video') ? 'video' : 'image';
        const newBanner = new Banner({ imageUrl: result.secure_url, mediaType, imagePublicId: result.public_id, type: type || 'top' });
        await newBanner.save();
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/admin/banner/:id', async (req, res) => {
    try {
        const banner = await Banner.findById(req.params.id);
        if (banner) {
            if (banner.imagePublicId) await cloudinary.uploader.destroy(banner.imagePublicId, { resource_type: banner.mediaType === 'video' ? 'video' : 'image' });
            await Banner.findByIdAndDelete(req.params.id);
        }
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================= ERROR HANDLER =================
app.use((err, req, res, next) => {
    console.error('❌', req.method, req.originalUrl, '→', err.message);
    res.status(err.status || 500).json({ error: err.message });
});

require('./microservices/gateway/orderPay')(app, { Order, Product });

// ================= FALLBACK =================
app.get(/.*/, (req, res) => {
    if (!req.path.startsWith('/api')) {
        res.sendFile(path.join(__dirname, 'public', 'index.html'));
    } else {
        res.status(404).json({ error: "API route not found" });
    }
});

app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));

if (process.env.RUN_SUBSERVICES === '1') require('./microservices/launcher')();

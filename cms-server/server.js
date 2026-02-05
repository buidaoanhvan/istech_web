const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const multer = require('multer');
const marked = require('marked');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = 3000;
const DATA_FILE = path.join(__dirname, '../data/posts.json');
const CAT_FILE = path.join(__dirname, '../data/categories.json');
const SETTINGS_FILE = path.join(__dirname, '../data/settings.json');
const UPLOAD_DIR = path.join(__dirname, '../images/uploads');
const JWT_SECRET = 'istech-super-secret-key-change-me'; // Should be env var

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Setup EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '../views'));

// Serve Static Files (Data, Images, Admin, etc.)
app.use(express.static(path.join(__dirname, '../')));

// Ensure directories exist
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (!fs.existsSync(path.dirname(DATA_FILE))) fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
if (!fs.existsSync(CAT_FILE)) fs.writeFileSync(CAT_FILE, JSON.stringify(["Web Design", "Technology", "Marketing"], null, 2));
if (!fs.existsSync(SETTINGS_FILE)) fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ title: 'ISTECH', description: '', keywords: '' }, null, 2));

// Setup Storage for Images
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, UPLOAD_DIR)
    },
    filename: function (req, file, cb) {
        const name = Date.now() + '-' + file.originalname.replace(/\s+/g, '-');
        cb(null, name)
    }
});
const upload = multer({ storage: storage });

// Helper to get settings
const getSettings = () => {
    let settings = { title: 'ISTECH', description: '', keywords: '', address: '', hotline: '', email: '', consultation_link: '', logo: '/logo.png' };
    if (fs.existsSync(SETTINGS_FILE)) {
        const fileData = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
        settings = { ...settings, ...fileData };
    }
    return settings;
};

// Helper to slugify
const slugify = text => text.toString().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');

// --- SSR Routes ---
app.get('/', (req, res) => {
    let posts = [];
    if (fs.existsSync(DATA_FILE)) {
        const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        posts = data.posts ? data.posts.slice(0, 3) : [];
    }
    res.render('index', { posts, settings: getSettings() });
});

app.get('/blog', (req, res) => {
    let posts = [];
    if (fs.existsSync(DATA_FILE)) {
        const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        posts = data.posts || [];
    }

    let categories = [];
    if (fs.existsSync(CAT_FILE)) {
        categories = JSON.parse(fs.readFileSync(CAT_FILE, 'utf8'));
    }

    res.render('blog', { posts, categories, activeCategory: 'All', settings: getSettings() });
});

app.get('/blog/category/:cat', (req, res) => {
    let posts = [];
    const catSlug = req.params.cat;
    let activeCategory = 'All';
    let categories = [];

    if (fs.existsSync(CAT_FILE)) {
        categories = JSON.parse(fs.readFileSync(CAT_FILE, 'utf8'));
    }

    if (fs.existsSync(DATA_FILE)) {
        const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        const allPosts = data.posts || [];

        // Filter
        posts = allPosts.filter(p => {
            const pCatSlug = slugify(p.category || '');
            if (pCatSlug === catSlug) {
                activeCategory = p.category; // Capture original name
                return true;
            }
            return false;
        });

        // Try to find nice name from category list if activeCategory is still slug
        const matchedCat = categories.find(c => slugify(c) === catSlug);
        if (matchedCat) activeCategory = matchedCat;

        if (posts.length === 0 && activeCategory === 'All') activeCategory = catSlug;
    }
    res.render('blog', { posts, categories, activeCategory, settings: getSettings() });
});

app.get('/blog/:slug', (req, res) => {
    if (!fs.existsSync(DATA_FILE)) return res.status(404).send('Not found');
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    const post = data.posts.find(p => p.slug === req.params.slug);

    if (!post) return res.status(404).send('Post not found');

    // Parse Markdown content
    const contentHtml = marked.parse(post.body || '');
    res.render('blog-detail', { post: { ...post, content: contentHtml }, settings: getSettings() });
});

// --- API Routes (for Admin) ---

// LOGIN (JWT)
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    // In production, use hashed password + database
    if (username === 'admin' && password === 'istech@2026') {
        const token = jwt.sign({ username, role: 'admin' }, JWT_SECRET, { expiresIn: '24h' });
        res.json({ success: true, token });
    } else {
        res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
});

// Auth Middleware (JWT)
const requireAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader) {
        const token = authHeader.split(' ')[1];
        jwt.verify(token, JWT_SECRET, (err, user) => {
            if (err) {
                return res.status(403).json({ error: 'Token invalid or expired' });
            }
            req.user = user;
            next();
        });
    } else {
        res.status(401).json({ error: 'Unauthorized' });
    }
};

// GET Posts
app.get('/api/posts', (req, res) => {
    if (!fs.existsSync(DATA_FILE)) {
        return res.json({ posts: [] });
    }
    const data = fs.readFileSync(DATA_FILE, 'utf8');
    res.json(JSON.parse(data));
});

// SAVE Posts (Replace all)
app.post('/api/posts', requireAuth, (req, res) => {
    const newData = req.body; // Expect { posts: [...] }
    fs.writeFileSync(DATA_FILE, JSON.stringify(newData, null, 2));
    res.json({ success: true, message: 'Saved successfully' });
});

// GET Categories
app.get('/api/categories', (req, res) => {
    if (!fs.existsSync(CAT_FILE)) return res.json([]);
    const data = fs.readFileSync(CAT_FILE, 'utf8');
    res.json(JSON.parse(data));
});

// SAVE Categories
app.post('/api/categories', requireAuth, (req, res) => {
    const newData = req.body;
    fs.writeFileSync(CAT_FILE, JSON.stringify(newData, null, 2));
    res.json({ success: true, message: 'Categories saved' });
});

// GET Settings
app.get('/api/settings', (req, res) => {
    if (!fs.existsSync(SETTINGS_FILE)) return res.json({});
    const data = fs.readFileSync(SETTINGS_FILE, 'utf8');
    res.json(JSON.parse(data));
});

// SAVE Settings
app.post('/api/settings', requireAuth, (req, res) => {
    const newData = req.body;
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(newData, null, 2));
    res.json({ success: true, message: 'Settings saved' });
});

// UPLOAD Image
app.post('/api/upload', upload.single('image'), requireAuth, (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const fileUrl = '/images/uploads/' + req.file.filename;
    res.json({ url: fileUrl });
});

// ADMIN Route
app.get('/admin', (req, res) => {
    res.render('admin', { settings: getSettings() });
});

app.listen(PORT, () => {
    console.log(`CMS Server running on http://localhost:${PORT}`);
});

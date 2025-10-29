const express = require('express');
const sqlite = require('sqlite');
const sqlite3 = require('sqlite3');
const cors = require('cors'); // Essential for connecting the HTML/JS frontend
const path = require('path'); // Required for serving static files

const app = express();
const PORT = 3000;
const DB_PATH = './kissanmart.db'; // The SQLite database file

let db; // Database instance

// --- Middleware Setup ---
app.use(express.json()); // To parse JSON bodies from the frontend
app.use(cors()); // Allow all cross-origin requests

// 1. Serve static files (like index.html) from the current directory
app.use(express.static(path.join(__dirname, '/'))); 

// --- Database Initialization and Table Creation ---

/**
 * Connects to the SQLite database and ensures the required tables are created and schema is up-to-date.
 */
async function initDb() {
    try {
        // Open the database connection using the modern async/await API
        db = await sqlite.open({
            filename: DB_PATH,
            driver: sqlite3.Database
        });

        console.log('Database connected successfully to:', DB_PATH);

        // 1. Define and create all tables (using IF NOT EXISTS)
        await db.exec(`
            -- Main user table for both consumers and producers
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_type TEXT NOT NULL,     -- EXPECTED: 'consumer' or 'farmer' due to existing CHECK constraint
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,  -- Ensure email is unique
                password TEXT NOT NULL
            );

            -- Table for tracking products (optional, for future expansion)
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                price REAL NOT NULL,
                unit TEXT
            );

            -- Table to store purchase history or temporary cart state
            CREATE TABLE IF NOT EXISTS carts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_email TEXT NOT NULL,    -- Links to the user
                item_name TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- Table to store specific producer details (e.g., farm name)
            CREATE TABLE IF NOT EXISTS producers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_email TEXT UNIQUE NOT NULL,
                farm_name TEXT,
                contact_number TEXT,
                location TEXT,
                FOREIGN KEY(user_email) REFERENCES users(email)
            );
        `);
        console.log('Database tables ensured.');

        // 2. Schema Migration: Attempt to add missing columns from previous versions.
        
        // Migration to fix the 'products' table (previous fix for unit column)
        try {
            await db.exec('ALTER TABLE products ADD COLUMN unit TEXT;');
            console.log('Schema migration: Added "unit" column to products table.');
        } catch (e) {
            // Ignore error if column already exists
             if (!e.message.includes('duplicate column name')) {
                console.warn('Migration warning (products table):', e.message);
            }
        }
        
        // 3. Initial data seeding
        await db.exec(`
            INSERT OR IGNORE INTO products (id, name, category, price, unit) VALUES
            (1, 'Organic Apples', 'Fruits', 120.00, 'kg'),
            (2, 'Fresh Spinach', 'Vegetables', 35.00, 'bunch'),
            (3, 'Groundnut Oil', 'Oils', 250.00, 'liter'),
            (4, 'Farm Fresh Tomatoes', 'Vegetables', 45.00, 'kg'),
            (5, 'Premium Basmati Rice', 'Grains', 90.00, 'kg'),
            (6, 'Fresh Turmeric Root', 'Spices', 80.00, '100g'),
            (7, 'Bananas (Yelakki)', 'Fruits', 50.00, 'dozen'),
            (8, 'Mustard Oil', 'Oils', 210.00, 'liter'),
            (9, 'Onions (Red)', 'Vegetables', 25.00, 'kg');
        `);
        console.log('Products seeded/verified successfully.');


    } catch (e) {
        console.error('FATAL: Error connecting or initializing database:', e);
        process.exit(1); // Exit if DB setup fails
    }
}


// --- API Endpoints ---

/**
 * Handles User/Producer Registration (called by index.html handleRegistration)
 * Stores user details in the 'users' table and, if producer, in the 'producers' table.
 */
app.post('/register', async (req, res) => {
    const { name, email, password, role } = req.body; 

    // --- NEW: Map the frontend role to the database's required user_type ---
    let dbUserType;
    if (role === 'Consumer') {
        dbUserType = 'consumer'; // Database expects 'consumer'
    } else if (role === 'Producer') {
        dbUserType = 'farmer';   // Database expects 'farmer'
    } else {
        // If the role is neither, use the original role, which will likely fail the constraint, but handles unexpected input gracefully.
        dbUserType = role; 
    }
    // ------------------------------------------------------------------------

    // Validation check: check if fields are filled (as requested by the user)
    if (!name || !email || !password || !dbUserType) {
        return res.status(400).json({ error: 'All fields are required.' });
    }

    try {
        // Check if user already exists
        const existingUser = await db.get('SELECT id, name, user_type FROM users WHERE email = ?', [email]); 
        if (existingUser) {
            // If user exists, simulate a "login"
            return res.status(200).json({ message: `Welcome back, ${existingUser.name}! Login successful.`, user: existingUser });
        }

        // 1. Insert into primary 'users' table using the mapped dbUserType
        const userResult = await db.run(
            'INSERT INTO users (user_type, name, email, password) VALUES (?, ?, ?, ?)', 
            [dbUserType, name, email, password]
        );
        const newUserId = userResult.lastID;

        // 2. If the role is 'Producer', insert into 'producers' table
        if (role === 'Producer') {
            await db.run(
                'INSERT INTO producers (user_email, farm_name) VALUES (?, ?)',
                [email, `${name}'s Fresh Farm`] // Placeholder farm name
            );
        }

        // 3. Respond with success
        res.status(201).json({
            message: `Registration successful! Welcome to KissanMart as a ${role}.`,
            userId: newUserId,
            role: role // Use 'role' for the frontend response payload
        });

    } catch (e) {
        // Handle database errors, particularly unique constraint violations on email
        if (e.message.includes('UNIQUE constraint failed')) {
            return res.status(409).json({ error: 'The email address is already registered. Please try logging in.' });
        }
        console.error('Database insertion error:', e);
        res.status(500).json({ error: 'Internal server error during registration.' });
    }
});

/**
 * Placeholder endpoint to demonstrate saving cart history
 */
app.post('/cart/add-history', async (req, res) => {
    // This is an example to show where the client would save a finalized order
    const { userEmail, itemName, quantity } = req.body;

    if (!userEmail || !itemName || !quantity) {
        return res.status(400).json({ error: 'Missing required cart fields.' });
    }

    try {
        await db.run(
            'INSERT INTO carts (user_email, item_name, quantity) VALUES (?, ?, ?)',
            [userEmail, itemName, quantity]
        );
        res.status(200).json({ message: 'Cart history item saved.' });
    } catch (e) {
        console.error('Cart history saving error:', e);
        res.status(500).json({ error: 'Failed to save cart history.' });
    }
});


// --- Server Start ---
initDb().then(() => {
    app.listen(PORT, () => {
        console.log(`Server is running on http://localhost:${PORT}`);
        console.log('You need to run "npm install express sqlite sqlite3 cors" first.');
    });
});

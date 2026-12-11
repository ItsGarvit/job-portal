require('dotenv').config();
const mysql = require('mysql2/promise');

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

const dbName = process.env.DB_NAME || 'job_portal';
const pool = mysql.createPool({ ...config, database: dbName, connectionLimit: 10 });

module.exports = { pool, config, dbName };

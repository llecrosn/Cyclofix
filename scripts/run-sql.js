require('dotenv').config();
const path = require('path');
const { execFileSync } = require('child_process');

const file = process.argv[2];
if (!file) {
    console.error('Usage : node scripts/run-sql.js <fichier.sql>');
    process.exit(1);
}
if (!process.env.DATABASE_URL) {
    console.error('Configuration manquante dans .env : DATABASE_URL (voir .env.example)');
    process.exit(1);
}

const sqlPath = path.resolve(__dirname, '..', file);
try {
    execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-d', process.env.DATABASE_URL, '-f', sqlPath], {
        stdio: 'inherit'
    });
} catch (err) {
    if (err.code === 'ENOENT') {
        console.error('psql est introuvable. Installez les outils client PostgreSQL et vérifiez le PATH.');
        process.exit(1);
    }
    process.exit(err.status || 1);
}
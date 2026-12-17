require('dotenv').config();

const required = ['DATABASE_URL', 'API_KEY'];
const missing = required.filter(name => !process.env[name]);
if (missing.length) {
    console.error('Configuration manquante dans .env : ' + missing.join(', ') + ' (voir .env.example)');
    process.exit(1);
}
if (Buffer.byteLength(process.env.API_KEY, 'utf8') < 32 || process.env.API_KEY.startsWith('CHANGE_ME')) {
    console.error(
        'API_KEY doit contenir au moins 32 octets aléatoires.\n' +
        'Générez-la avec (Windows, macOS, Linux) :\n' +
        '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
    process.exit(1);
}

const app = require('./app');
const port = process.env.PORT || 3000;

app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
});
const fs = require('fs');
const read = f => fs.readFileSync(__dirname + '/' + f, 'utf8');
let html = read('index.html').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '').replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + read('style.css') + '</style>');
for (const f of ['js/engine.js', 'js/app.js']) html = html.replace('<script src="' + f + '"></script>', () => '<script>\n' + read(f) + '</script>');
fs.mkdirSync(__dirname + '/dist', { recursive: true });
fs.writeFileSync(__dirname + '/dist/code-racers.html', html);

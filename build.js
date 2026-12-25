const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');
const matter = fs.readFileSync('matter.min.js', 'utf8');
const config = fs.readFileSync('game-config.js', 'utf8');
const game = fs.readFileSync('game.js', 'utf8');
let out = html
  .replace('<script src="matter.min.js"></script>', '<script>\n' + matter + '\n</script>')
  .replace('<script src="game-config.js"></script>', '<script>\n' + config + '\n</script>')
  .replace('<script src="game.js"></script>', '<script>\n' + game + '\n</script>');
out = out.replace('<title>愤怒的小鸟 · 弹弓大作战</title>', '<title>愤怒的小鸟 · 弹弓大作战</title>');
fs.writeFileSync('愤怒的小鸟.html', out, 'utf8');
console.log('built 愤怒的小鸟.html', (out.length / 1024).toFixed(1) + ' KB');

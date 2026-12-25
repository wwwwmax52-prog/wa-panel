import express from 'express'
import QRCode from 'qrcode'
import pino from 'pino'
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'

// ============ НАСТРОЙКИ ============
const QUIET_START = 0      // тихие часы: с 00:00
const QUIET_END = 7        // до 07:00
const DAILY_LIMIT = 40     // макс ответов в сутки на аккаунт
const MIN_DELAY_SEC = 30   // мин задержка ответа
const MAX_DELAY_SEC = 180  // макс задержка

const PHRASES = {
  1: ['Привет! Как дела?', 'Что нового?', 'Скучно, чем занимаешься?', 'Ты как?', 'Ага, понял)', 'Интересно, расскажи ещё', 'Ясно)', 'Давно не общались'],
  2: ['Привет, всё ок', 'Да ничего особенного, а у тебя?', 'Работаю потихоньку', 'Нормально всё', 'Понял тебя', 'Хаха, точно', 'Согласен', 'Ну рассказывай'],
  3: ['Йо, как сам?', 'Что делаешь?', 'Давно не общались', 'Ясно', 'Прикольно', 'А потом что?', 'Норм тема', 'Ага'],
  4: ['Всё путём', 'Сижу отдыхаю', 'Согласен', 'Точно-точно', 'Да нормально', 'Расскажи подробнее', 'О, кстати да', 'Хах']
}

const PAIRS = { 1: 2, 2: 1, 3: 4, 4: 3 }
// ===================================

const accounts = {}
for (const id of [1, 2, 3, 4]) {
  accounts[id] = { id, sock: null, qr: null, pairCode: null, status: 'запуск...', number: null, counter: 0, lastReset: Date.now() }
}

function isQuietHours() {
  const h = new Date().getHours()
  return h >= QUIET_START && h < QUIET_END
}

function randomPhrase(id) {
  const list = PHRASES[id]
  return list[Math.floor(Math.random() * list.length)]
}

function checkReset(a) {
  if (Date.now() - a.lastReset > 24 * 3600 * 1000) {
    a.counter = 0
    a.lastReset = Date.now()
  }
}

async function startAccount(id) {
  const a = accounts[id]
  const { state, saveCreds } = await useMultiFileAuthState(`./auth_${id}`)
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Windows', 'Chrome', '120.0.0']
  })
  a.sock = sock

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (upd) => {
    const { connection, lastDisconnect, qr } = upd
    if (qr) {
      a.qr = await QRCode.toDataURL(qr)
      a.pairCode = null
      a.status = 'Сканируй QR'
    }
    if (connection === 'open') {
      a.status = 'Подключён ✅'
      a.qr = null
      a.number = sock.user.id.split(':')[0]
      console.log(`Аккаунт ${id} подключён: ${a.number}`)
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      a.status = 'Отключён'
      if (code !== DisconnectReason.loggedOut) {
        setTimeout(() => startAccount(id), 5000)
      } else {
        a.status = 'Вышел — нужен новый QR'
      }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages }) => {
    try {
      const msg = messages[0]
      if (!msg.message || msg.key.fromMe) return
      const from = msg.key.remoteJid
      if (!from.endsWith('@s.whatsapp.net')) return

      const partner = accounts[PAIRS[id]]
      if (!partner?.number) return
      if (!from.startsWith(partner.number)) return

      checkReset(a)
      if (a.counter >= DAILY_LIMIT) return
      if (isQuietHours()) return
      if (Math.random() < 0.2) return

      a.counter++
      const delay = (MIN_DELAY_SEC + Math.random() * (MAX_DELAY_SEC - MIN_DELAY_SEC)) * 1000

      setTimeout(async () => {
        try {
          await sock.sendPresenceUpdate('composing', from)
          await new Promise(r => setTimeout(r, 2000 + Math.random() * 3000))
          await sock.sendMessage(from, { text: randomPhrase(id) })
        } catch (e) { console.log(`Ошибка отправки acc${id}:`, e.message) }
      }, delay)
    } catch (e) { console.log('Ошибка обработки:', e.message) }
  })
}

// ---------- Веб-панель ----------
const app = express()
app.use(express.urlencoded({ extended: true }))

function card(a) {
  let inner = `<h3>Аккаунт ${a.id} <small style="color:#888">(пара: ${PAIRS[a.id]})</small></h3>
  <p class="${a.status.includes('✅') ? 'ok' : 'wait'}">${a.status}</p>`
  if (a.number) inner += `<p>📞 ${a.number} · сегодня ответов: ${a.counter}/${DAILY_LIMIT}</p>`
  if (a.qr) inner += `<img src="${a.qr}" alt="QR">`
  if (a.pairCode) inner += `<p>Код для связи:</p><p class="code">${a.pairCode}</p><p style="color:#888">WhatsApp → Связанные устройства → Связать по номеру телефона</p>`
  inner += `<form method="post" action="/pair/${a.id}">
    <input name="phone" placeholder="Номер телефона, напр. 79001234567">
    <button>Получить код вместо QR</button>
  </form>`
  return `<div class="card">${inner}</div>`
}

app.get('/', (req, res) => {
  const cards = Object.values(accounts).map(card).join('')
  res.send(`<!DOCTYPE html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5"><title>WA Панель</title>
<style>
body{font-family:sans-serif;background:#111;color:#eee;margin:0;padding:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.card{background:#1e1e1e;border-radius:12px;padding:16px}
img{width:100%;max-width:240px;border-radius:8px;background:#fff}
input{padding:8px;width:100%;box-sizing:border-box;border-radius:6px;border:1px solid #444;background:#111;color:#eee}
button{margin-top:8px;padding:10px;width:100%;border:0;border-radius:6px;background:#25D366;font-weight:bold;cursor:pointer}
.ok{color:#25D366}.wait{color:#f1c40f}.code{font-size:24px;letter-spacing:2px;color:#f1c40f}
</style></head><body>
<h2>📱 Панель WhatsApp-ботов</h2>
<div class="grid">${cards}</div>
<p style="color:#888">Страница обновляется сама каждые 5 секунд</p>
</body></html>`)
})

app.post('/pair/:id', async (req, res) => {
  const id = +req.params.id
  const phone = (req.body.phone || '').replace(/\D/g, '')
  const a = accounts[id]
  try {
    if (!a.sock || !phone) throw new Error('Проверь номер или подожди запуска')
    a.pairCode = await a.sock.requestPairingCode(phone)
  } catch (e) {
    a.pairCode = 'Ошибка: ' + e.message
  }
  res.redirect('/')
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log('Панель запущена на порту ' + PORT))

for (const id of [1, 2, 3, 4]) {
  startAccount(id).catch(e => console.log(`Ошибка запуска acc${id}:`, e.message))
}

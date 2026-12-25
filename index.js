import express from 'express'
import QRCode from 'qrcode'
import pino from 'pino'
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'

// ============ НАСТРОЙКИ ============
const QUIET_ENABLED = false
const QUIET_START = 0
const QUIET_END = 7
const DAILY_LIMIT = 40
const MIN_DELAY_SEC = 10
const MAX_DELAY_SEC = 40
const SKIP_CHANCE = 0
const MAX_MSG_AGE_MIN = 5

const PHRASES = {
  1: ['Привет! Как дела?', 'Что нового?', 'Чем занимаешься?', 'Ты как?', 'Ага, понял)', 'Расскажи ещё', 'Ясно)', 'Давно не общались'],
  2: ['Привет, всё ок', 'Да ничего особенного, а у тебя?', 'Работаю потихоньку', 'Нормально всё', 'Понял тебя', 'Хаха, точно', 'Согласен', 'Ну рассказывай'],
  3: ['Йо, как сам?', 'Что делаешь?', 'Давно не общались', 'Ясно', 'Прикольно', 'А потом что?', 'Норм тема', 'Ага'],
  4: ['Всё путём', 'Сижу отдыхаю', 'Согласен', 'Точно-точно', 'Да нормально', 'Расскажи подробнее', 'О, кстати да', 'Хах']
}

const PAIRS = { 1: 2, 2: 1, 3: 4, 4: 3 }
// ===================================

const accounts = {}
for (const id of [1, 2, 3, 4]) {
  accounts[id] = { id, sock: null, qr: null, pairCode: null, status: 'запуск...', number: null, counter: 0, lastReset: Date.now(), events: [], partnerJid: null }
}

function logEvent(a, text) {
  const time = new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow' })
  a.events.unshift(`[${time}] ${text}`)
  a.events = a.events.slice(0, 6)
  console.log(`ACC${a.id}: ${text}`)
}

function isQuietHours() {
  if (!QUIET_ENABLED) return false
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
      logEvent(a, 'жду QR')
    }
    if (connection === 'open') {
      a.status = 'Подключён ✅'
      a.qr = null
      a.number = sock.user.id.split(':')[0]
      logEvent(a, `подключён, номер ${a.number}`)
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      a.status = 'Отключён'
      logEvent(a, `соединение закрыто, код ${code}`)
      if (code !== 401) {
        setTimeout(() => startAccount(id), 5000)
      } else {
        a.status = 'Вышел — нужен новый QR'
      }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue

        const from = msg.key.remoteJid
        const alt = msg.key.remoteJidAlt || ''

        const ts = Number(msg.messageTimestamp || 0) * 1000
        if (ts && Date.now() - ts > MAX_MSG_AGE_MIN * 60 * 1000) {
          logEvent(a, 'старое сообщение — пропускаю')
          continue
        }

        const personal = from.endsWith('@s.whatsapp.net') || from.endsWith('@lid')
        if (!personal) { logEvent(a, `пропуск: не личный чат (${from})`); continue }

        logEvent(a, `входящее от ${from.split('@')[0]}`)

        const partner = accounts[PAIRS[id]]
        if (!partner?.number) {
          logEvent(a, `пропуск: партнёр acc${PAIRS[id]} не подключён`)
          continue
        }

        // определяем номер, если возможно
        let senderNum = null
        if (from.endsWith('@s.whatsapp.net')) senderNum = from.split('@')[0]
        else if (alt.endsWith('@s.whatsapp.net')) senderNum = alt.split('@')[0]

        // ЗАПОМИНАЕМ собеседника по его JID (работает с любым форматом)
        if (!a.partnerJid) {
          if (senderNum && !senderNum.startsWith(partner.number)) {
            logEvent(a, `пропуск: ${senderNum} не партнёр`)
            continue
          }
          a.partnerJid = from
          logEvent(a, `запомнил собеседника: ${from.split('@')[0]}`)
        } else if (from !== a.partnerJid) {
          logEvent(a, 'пропуск: пишет не партнёр')
          continue
        }

        checkReset(a)
        if (a.counter >= DAILY_LIMIT) { logEvent(a, 'пропуск: дневной лимит'); continue }
        if (isQuietHours()) { logEvent(a, 'пропуск: тихие часы'); continue }
        if (Math.random() < SKIP_CHANCE) { logEvent(a, 'пропуск: случайно'); continue }

        a.counter++
        const delay = (MIN_DELAY_SEC + Math.random() * (MAX_DELAY_SEC - MIN_DELAY_SEC)) * 1000
        logEvent(a, `отвечу через ${Math.round(delay / 1000)} сек`)

        setTimeout(async () => {
          try {
            await sock.sendPresenceUpdate('composing', from)
            await new Promise(r => setTimeout(r, 1500))
            await sock.sendMessage(from, { text: randomPhrase(id) })
            logEvent(a, 'ответ отправлен ✅')
          } catch (e) {
            logEvent(a, 'ошибка отправки: ' + e.message)
          }
        }, delay)
      } catch (e) {
        logEvent(a, 'ошибка обработки: ' + e.message)
      }
    }
  })
}

// ---------- Веб-панель ----------
const app = express()
app.use(express.urlencoded({ extended: true }))

function card(a) {
  let inner = `<h3>Аккаунт ${a.id} <small style="color:#888">(пара: ${PAIRS[a.id]})</small></h3>
  <p class="${a.status.includes('✅') ? 'ok' : 'wait'}">${a.status}</p>`
  if (a.number) inner += `<p>📞 ${a.number} · ответов сегодня: ${a.counter}/${DAILY_LIMIT}</p>`
  if (a.qr) inner += `<img src="${a.qr}" alt="QR">`
  if (a.pairCode) inner += `<p>Код для связи:</p><p class="code">${a.pairCode}</p>`
  inner += `<form method="post" action="/pair/${a.id}">
    <input name="phone" placeholder="Номер, напр. 79001234567">
    <button>Получить код вместо QR</button>
  </form>`
  inner += `<div class="log">${a.events.map(e => `<div>${e}</div>`).join('') || '<div>событий пока нет</div>'}</div>`
  return `<div class="card">${inner}</div>`
}

app.get('/', (req, res) => {
  const cards = Object.values(accounts).map(card).join('')
  res.send(`<!DOCTYPE html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5"><title>WA Панель</title>
<style>
body{font-family:sans-serif;background:#111;color:#eee;margin:0;padding:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.card{background:#1e1e1e;border-radius:12px;padding:16px}
img{width:100%;max-width:240px;border-radius:8px;background:#fff}
input{padding:8px;width:100%;box-sizing:border-box;border-radius:6px;border:1px solid #444;background:#111;color:#eee}
button{margin-top:8px;padding:10px;width:100%;border:0;border-radius:6px;background:#25D366;font-weight:bold;cursor:pointer}
.ok{color:#25D366}.wait{color:#f1c40f}.code{font-size:22px;letter-spacing:2px;color:#f1c40f}
.log{margin-top:10px;background:#111;border-radius:8px;padding:10px;font-size:12px;color:#8ab4f8;word-break:break-all}
.log div{margin-bottom:4px;border-bottom:1px solid #222;padding-bottom:4px}
</style></head><body>
<h2>📱 Панель WhatsApp-ботов</h2>
<div class="grid">${cards}</div>
<p style="color:#888">Обновление каждые 5 сек</p>
</body></html>`)
})

app.post('/pair/:id', async (req, res) => {
  const id = +req.params.id
  const phone = (req.body.phone || '').replace(/\D/g, '')
  const a = accounts[id]
  try {
    if (!a.sock || !phone) throw new Error('проверь номер')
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

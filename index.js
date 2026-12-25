import express from 'express'
import QRCode from 'qrcode'
import pino from 'pino'
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'

// ============ НАСТРОЙКИ ============
const QUIET_ENABLED = true       // ночью не пишем
const QUIET_START = 23           // с 23:00 по Москве
const QUIET_END = 7              // до 07:00
const DAILY_LIMIT = 40           // реплик в день на аккаунт
const MIN_DELAY_SEC = 20         // пауза между репликами
const MAX_DELAY_SEC = 150
const PAUSE_BETWEEN_DIALOGS_MIN = 120 // пауза между диалогами (мин)
const PAUSE_BETWEEN_DIALOGS_MAX = 360 // (макс, мин)

// ============ СЦЕНАРИИ ДИАЛОГОВ ============
// Чётные реплики говорит один аккаунт, нечётные — второй
const DIALOGS = [
  [
    'Привет! Давно не виделись, как ты?',
    'Привет! Нормально, работаю много. А ты как?',
    'Тоже закрутился. Слушай, ты в зал ещё ходишь?',
    'Да, стараюсь раза три в неделю. Правда иногда ленюсь)',
    'Красавчик. Я вот бросил, надо возвращаться',
    'Давай вместе сходим на следующей неделе?',
    'Договорились! Напиши в среду, созвонимся',
    'Окей. Кстати, ты новый фильм видел, который все обсуждают?',
    'Нет ещё, всё некогда. Стоит смотреть?',
    'Мне понравился, но на любителя. Музыка там отличная',
    'Тогда на выходных гляну. Семья как?',
    'Всё хорошо, дети растут. Старший в школу пошёл в этом году',
    'Ого, время летит! Передавай привет всем',
    'Обязательно. Ладно, побежал на работу, был рад пообщаться',
    'И ты давай, до связи!'
  ],
  [
    'Йо! Ты чего вчера не был онлайн?',
    'Привет) Телефон разряжался, зарядку забыл на работе',
    'Бывает) Я тебе писал по поводу субботы',
    'А, точно! Так что там? Гуляем?',
    'Думал на шашлыки выбраться, прогноз солнечный',
    'О, отличная идея! Куда поедем, на старое место?',
    'Да, туда, где в прошлый раз были. Только пораньше надо выехать',
    'Договорились, часов в 9?',
    'Да, в 9 норм. Возьми мангал, я продукты соберу',
    'Забрал. И воду не забудь, в прошлый раз жара была',
    'Учту) Созвонимся в пятницу вечером',
    'Давай, буду ждать. Как работа вообще?',
    'Шумиха одна, премию обещали, но пока тишина',
    'Надеюсь, дадут. Ладно, рад был, пока!',
    'Пока-пока!'
  ],
  [
    'Привет! Помнишь, ты советовал того подрядчика?',
    'Привет. Да, помню. Что, доделал ремонт?',
    'Почти, плитку положили. Работа нормальная, но дороже вышло',
    'Зато качество. Я своему так же говорю)',
    'Согласен. Теперь хочу кухню заказать, не знаешь где?',
    'Мне коллега делал в фирме у дома, скину контакты вечером',
    'О, буду очень благодарен!',
    'Не за что. Ты как вообще, не болеешь больше?',
    'Нет, всё прошло, спасибо. Я на спорте теперь постоянно',
    'Правильно, надо здоровье беречь. Мне тоже пора',
    'Давай вместе начнём, у меня абонемент есть',
    'Хорошая мысль! С понедельника?',
    'С понедельника так с понедельника)',
    'Вот и договорились. Ладно, до вечера!',
    'До вечера!'
  ],
  [
    'Здарова! Слушай, ты же в фотографиях разбираешься?',
    'Привет) Ну, немного, а что нужно?',
    'Хочу себе камеру простую, для семьи. Что посоветуешь?',
    'Бюджет какой? Для старта много денег не надо',
    'Ну тысяч пятьдесят максимум',
    'Тогда смотри китовый комплект, для дома самое то',
    'А в телефоне же вроде тоже неплохо снимает?',
    'Телефон — это телефон. Камера даст совсем другое качество',
    'Логично) Съезжу в магазин на выходных, гляну вживую',
    'Правильно, в руках подержи обязательно',
    'Спасибо за совет, выручил! Как сам-то?',
    'Всё отлично, в отпуск скоро, планирую поездку',
    'О, куда собрался?',
    'Пока выбираю между морем и горами. Подскажешь что-то?',
    'Однозначно море! Отдохнёшь и телом и душой',
    'Пожалуй, ты прав. Ну, спасибо, поболтаем ещё!',
    'Конечно, всегда рад! До связи!'
  ]
]

const PAIRS = { 1: 2, 2: 1, 3: 4, 4: 3 }
// ===================================

const accounts = {}
for (const id of [1, 2, 3, 4]) {
  accounts[id] = { id, sock: null, qr: null, pairCode: null, status: 'запуск...', number: null, counter: 0, lastReset: Date.now(), events: [] }
}

// состояние диалогов для пар (ключ — младший номер в паре)
const pairState = {
  1: { running: false, dialog: null, step: 0, nextAt: null, lastDialogIdx: -1 },
  3: { running: false, dialog: null, step: 0, nextAt: null, lastDialogIdx: -1 }
}

function logEvent(a, text) {
  const time = new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow' })
  a.events.unshift(`[${time}] ${text}`)
  a.events = a.events.slice(0, 6)
  console.log(`ACC${a.id}: ${text}`)
}

function mskHour() {
  return +new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', hour: 'numeric', hour12: false })
}

function isQuietHours() {
  if (!QUIET_ENABLED) return false
  const h = mskHour()
  return h >= QUIET_START || h < QUIET_END
}

function checkReset(a) {
  if (Date.now() - a.lastReset > 24 * 3600 * 1000) {
    a.counter = 0
    a.lastReset = Date.now()
  }
}

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1))
}

function pickDialog(ps) {
  let idx = randomInt(0, DIALOGS.length - 1)
  if (idx === ps.lastDialogIdx) idx = (idx + 1) % DIALOGS.length
  ps.lastDialogIdx = idx
  return DIALOGS[idx]
}

// ---------- ДВИЖОК ДИАЛОГОВ ----------
async function startDialog(leadId) {
  const ps = pairState[leadId]
  const a = accounts[leadId]
  const b = accounts[PAIRS[leadId]]
  if (!a.sock || !b.sock || !a.number || !b.number) {
    logEvent(a, 'не могу начать: пара подключена не полностью')
    return
  }
  ps.running = true
  ps.dialog = pickDialog(ps)
  ps.step = 0
  logEvent(a, `▶ диалог начат (${ps.dialog.length} реплик)`)
  scheduleNext(leadId, randomInt(20, 60))
}

function stopDialog(leadId) {
  const ps = pairState[leadId]
  ps.running = false
  ps.dialog = null
  logEvent(accounts[leadId], '⏹ диалог остановлен')
}

function scheduleNext(leadId, delaySec) {
  const ps = pairState[leadId]
  if (!ps.running) return
  ps.nextAt = Date.now() + delaySec * 1000
  setTimeout(() => sendStep(leadId), delaySec * 1000)
}

async function sendStep(leadId) {
  const ps = pairState[leadId]
  if (!ps.running || !ps.dialog) return

  const a = accounts[leadId]
  const b = accounts[PAIRS[leadId]]

  if (!a.sock || !b.sock) {
    logEvent(a, 'пауза диалога: кто-то из пары не в сети')
    scheduleNext(leadId, 300)
    return
  }

  if (isQuietHours()) {
    logEvent(a, 'тихие часы — диалог спит')
    scheduleNext(leadId, 600)
    return
  }

  checkReset(a); checkReset(b)
  if (a.counter >= DAILY_LIMIT || b.counter >= DAILY_LIMIT) {
    logEvent(a, 'дневной лимит исчерпан — до завтра')
    ps.running = false
    scheduleRestart(leadId)
    return
  }

  const text = ps.dialog[ps.step]
  const speaker = (ps.step % 2 === 0) ? a : b
  const listener = (ps.step % 2 === 0) ? b : a

  try {
    const jid = `${listener.number}@s.whatsapp.net`
    await speaker.sock.sendPresenceUpdate('composing', jid)
    await new Promise(r => setTimeout(r, 1500 + Math.random() * 2000))
    await speaker.sock.sendMessage(jid, { text })
    speaker.counter++
    logEvent(speaker, `реплика ${ps.step + 1}/${ps.dialog.length}: «${text.slice(0, 30)}…»`)
  } catch (e) {
    logEvent(speaker, 'ошибка отправки: ' + e.message)
    scheduleNext(leadId, 60)
    return
  }

  ps.step++
  if (ps.step >= ps.dialog.length) {
    logEvent(a, '🏁 диалог завершён, пауза до следующего')
    ps.running = false
    scheduleRestart(leadId)
    return
  }
  scheduleNext(leadId, randomInt(MIN_DELAY_SEC, MAX_DELAY_SEC))
}

function scheduleRestart(leadId) {
  const pause = randomInt(PAUSE_BETWEEN_DIALOGS_MIN, PAUSE_BETWEEN_DIALOGS_MAX) * 60
  setTimeout(() => {
    if (!pairState[leadId].running) startDialog(leadId)
  }, pause * 1000)
}

function maybeAutoStart(id) {
  const leadId = (id === 1 || id === 2) ? 1 : 3
  const a = accounts[leadId]
  const b = accounts[PAIRS[leadId]]
  if (a.number && b.number && !pairState[leadId].running) {
    logEvent(a, 'оба аккаунта пары онлайн — стартую диалог через минуту')
    setTimeout(() => {
      if (!pairState[leadId].running) startDialog(leadId)
    }, 60000)
  }
}

// ---------- ПОДКЛЮЧЕНИЕ АККАУНТОВ ----------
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
      maybeAutoStart(id)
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

  // входящие только логируем (диалогом управляет движок, чтобы не было каши)
  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue
      const ts = Number(msg.messageTimestamp || 0) * 1000
      if (ts && Date.now() - ts > 5 * 60 * 1000) continue
      logEvent(a, `входящее от ${msg.key.remoteJid.split('@')[0]}`)
    }
  })
}

// ---------- ВЕБ-ПАНЕЛЬ ----------
const app = express()
app.use(express.urlencoded({ extended: true }))

function pairControls(leadId) {
  const ps = pairState[leadId]
  const label = `Пара ${leadId} ↔ ${PAIRS[leadId]}`
  let status = ps.running
    ? `▶ идёт диалог: реплика ${ps.step + 1}/${ps.dialog.length}`
    : '⏹ диалог не запущен (автостарт при подключении обоих)'
  return `<div class="pair">
    <b>${label}</b>
    <p class="${ps.running ? 'ok' : 'wait'}">${status}</p>
    <form method="post" action="/start/${leadId}"><button>▶ Начать диалог</button></form>
    <form method="post" action="/stop/${leadId}"><button class="red">⏹ Остановить</button></form>
  </div>`
}

function card(a) {
  let inner = `<h3>Аккаунт ${a.id} <small style="color:#888">(пара: ${PAIRS[a.id]})</small></h3>
  <p class="${a.status.includes('✅') ? 'ok' : 'wait'}">${a.status}</p>`
  if (a.number) inner += `<p>📞 ${a.number} · реплик сегодня: ${a.counter}/${DAILY_LIMIT}</p>`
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
  const controls = pairControls(1) + pairControls(3)
  res.send(`<!DOCTYPE html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5"><title>WA Панель</title>
<style>
body{font-family:sans-serif;background:#111;color:#eee;margin:0;padding:16px}
.controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-bottom:14px}
.pair{background:#232838;border-radius:12px;padding:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.card{background:#1e1e1e;border-radius:12px;padding:16px}
img{width:100%;max-width:240px;border-radius:8px;background:#fff}
input{padding:8px;width:100%;box-sizing:border-box;border-radius:6px;border:1px solid #444;background:#111;color:#eee}
button{margin-top:8px;padding:10px;width:100%;border:0;border-radius:6px;background:#25D366;font-weight:bold;cursor:pointer}
button.red{background:#e74c3c}
.ok{color:#25D366}.wait{color:#f1c40f}.code{font-size:22px;letter-spacing:2px;color:#f1c40f}
.log{margin-top:10px;background:#111;border-radius:8px;padding:10px;font-size:12px;color:#8ab4f8;word-break:break-all}
.log div{margin-bottom:4px;border-bottom:1px solid #222;padding-bottom:4px}
</style></head><body>
<h2>📱 Панель WhatsApp-ботов</h2>
<div class="controls">${controls}</div>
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

app.post('/start/:lead', (req, res) => {
  stopDialog(+req.params.lead)
  startDialog(+req.params.lead)
  res.redirect('/')
})

app.post('/stop/:lead', (req, res) => {
  stopDialog(+req.params.lead)
  res.redirect('/')
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log('Панель запущена на порту ' + PORT))

for (const id of [1, 2, 3, 4]) {
  startAccount(id).catch(e => console.log(`Ошибка запуска acc${id}:`, e.message))
}

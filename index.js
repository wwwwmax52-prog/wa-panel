import express from 'express'
import QRCode from 'qrcode'
import pino from 'pino'
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'

// ============ НАСТРОЙКИ ============
const ACCOUNT_IDS = [1, 2, 3, 4]
const HUB_ID = 1
const PARTNER_IDS = [2, 3, 4]

const QUIET_ENABLED = false   // для ночного теста; потом вернуть true
const QUIET_START = 23
const QUIET_END = 7
const DAILY_LIMIT = 100
const CHAT_INTERVAL_MIN = 30
const JITTER_MIN = 7
const MINI_DELAY_MIN = 15
const MINI_DELAY_MAX = 75
// ==================================

const MINI_DIALOGS = [
  [
    'Привет! Ты матч вчера смотрел?',
    'Привет) Да, только конец успел. Красивый гол был в конце',
    'Это точно! Я чуть с дивана не упал)',
    'Ха-ха, представил. Ладно, рад поболтать, на работу побежал',
    'Давай, удачи!'
  ],
  [
    'Слушай, а ты плов готовить умеешь?',
    'Более-менее) А что, хочешь рецепт?',
    'Да, хочется нормальный сделать, а не как обычно',
    'Секрет — хорошая морковь и не жалеть зиры. Скину рецепт вечером',
    'О, буду ждать, спасибо!'
  ],
  [
    'Йо! На дачу на выходных собираешься?',
    'Привет! Да, надо грядки глянуть, всю неделю дождь был',
    'У нас тоже всё мокрое. Прогноз обещает солнце в субботу',
    'Отлично, тогда поеду. Теплицу хочу доделать наконец',
    'Удачи! Я вот забор чинить буду, если что — зови помогу',
    'Договорились!'
  ],
  [
    'Привет! Ты на машине сегодня ездишь? Как дороги?',
    'Привет. Ездил, всё нормально, только утром было скользко',
    'Понял, спасибо. Я позже выезжаю, посмотрю что там',
    'Аккуратнее на мосту, там яму так и не заасфальтировали',
    'Спасибо за предупреждение!'
  ],
  [
    'Ты сериал тот новый начал смотреть?',
    'Нет ещё, а стоит?',
    'Мне зашёл, первые серии затягивают. Осторожно, залипнешь)',
    'Ха, тогда на выходниках начну. Давно ничего нормального не было',
    'Ну потом обсудим, мне интересно мнение'
  ],
  [
    'Привет! Как неделя вообще, не завалили на работе?',
    'Привет. Пока держусь, но пятница будет жаркая',
    'Держись! Мне бы твоё спокойствие)',
    'Ха-ха, это только с виду спокойствие. Ладно, побежал',
    'Удачи, до связи!'
  ],
  [
    'Слушай, а что там с нашими на выходных, есть идеи?',
    'Привет) Думал просто в парк сходить, погода вроде хорошая будет',
    'Мне подходит. С утра или после обеда?',
    'Давай после обеда, утром дела есть',
    'Договорились, созвонимся в пятницу',
    'Окей!'
  ],
  [
    'Йо, помнишь, как мы в прошлом году на рыбалку выбирались?',
    'Ха, конечно! Ты же тогда телефон чуть не утопил',
    'Не напоминай)) Это была волна, я ни при чём',
    'Конечно-конечно) Надо повторить этим летом',
    'Однозначно! Возьму waterproof чехол теперь',
    'Вот это правильный подход))'
  ]
]

const accounts = {}
for (const id of ACCOUNT_IDS) {
  accounts[id] = { id, sock: null, qr: null, pairCode: null, status: 'запуск...', number: null, counter: 0, lastReset: Date.now(), events: [] }
}

const hub = { running: false, partner: null, dialog: null, step: 0, nextChatAt: null, bag: [] }

// карта внутренних адресов: "кто видит:номер собеседника" -> LID
const lidMap = {}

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

function fmtMSK(ts) {
  return new Date(ts).toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' })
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

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function nextPartner() {
  if (hub.bag.length === 0) hub.bag = shuffle([...PARTNER_IDS])
  while (hub.bag.length) {
    const id = hub.bag.pop()
    if (accounts[id]?.number) return id
  }
  return null
}

function pickDialog() {
  return MINI_DIALOGS[randomInt(0, MINI_DIALOGS.length - 1)]
}

function resolveJid(fromAcc, targetAcc) {
  const known = lidMap[`${fromAcc.id}:${targetAcc.number}`]
  return known || `${targetAcc.number}@s.whatsapp.net`
}

async function trySend(speaker, jid, text) {
  try {
    await speaker.sock.sendPresenceUpdate('composing', jid)
    await new Promise(r => setTimeout(r, 1200 + Math.random() * 1800))
    await speaker.sock.sendMessage(jid, { text })
    return true
  } catch (e) {
    console.log(`ACC${speaker.id} отправка не удалась (${jid.split('@')[1]}): ${e.message}`)
    return false
  }
}

function startChat(partnerId) {
  const a = accounts[HUB_ID]
  const b = accounts[partnerId]
  if (!a.sock || !a.number || !b?.sock || !b.number) {
    logEvent(a, 'не могу начать: аккаунты не подключены')
    hub.nextChatAt = Date.now() + 60000
    return
  }
  hub.running = true
  hub.partner = partnerId
  hub.dialog = pickDialog()
  hub.step = 0
  logEvent(a, `▶ разговор с аккаунтом ${partnerId} (${hub.dialog.length} реплик)`)
  scheduleStep(randomInt(5, 20))
}

function stopChat() {
  hub.running = false
  hub.dialog = null
  logEvent(accounts[HUB_ID], '⏹ остановлено')
}

function scheduleStep(delaySec) {
  if (!hub.running) return
  setTimeout(() => sendStep(), delaySec * 1000)
}

async function sendStep() {
  if (!hub.running || !hub.dialog) return

  const a = accounts[HUB_ID]
  const b = accounts[hub.partner]

  if (!a.sock || !b?.sock) {
    logEvent(a, 'пауза: кто-то не в сети')
    scheduleStep(120)
    return
  }

  if (isQuietHours()) {
    logEvent(a, 'тихие часы — спим до утра')
    hub.running = false
    hub.nextChatAt = Date.now() + 600000
    return
  }

  checkReset(a); checkReset(b)
  if (a.counter >= DAILY_LIMIT || b.counter >= DAILY_LIMIT) {
    logEvent(a, 'дневной лимит — до завтра')
    hub.running = false
    hub.nextChatAt = Date.now() + 3600000
    return
  }

  const text = hub.dialog[hub.step]
  const speaker = (hub.step % 2 === 0) ? a : b
  const listener = (hub.step % 2 === 0) ? b : a

  let jid = resolveJid(speaker, listener)
  let sent = await trySend(speaker, jid, text)

  if (!sent) {
    const alt = jid.endsWith('@lid')
      ? `${listener.number}@s.whatsapp.net`
      : lidMap[`${speaker.id}:${listener.number}`]
    if (alt && alt !== jid) {
      jid = alt
      sent = await trySend(speaker, jid, text)
    }
  }

  if (!sent) {
    logEvent(speaker, `❌ не знаю адрес аккаунта ${listener.id} — отправь вручную сообщение между аккаунтами ${speaker.id} и ${listener.id}`)
    scheduleStep(180)
    return
  }

  speaker.counter++
  logEvent(speaker, `реплика ${hub.step + 1}/${hub.dialog.length}: «${text.slice(0, 30)}…»`)

  hub.step++
  if (hub.step >= hub.dialog.length) {
    logEvent(a, `🏁 разговор с аккаунтом ${hub.partner} завершён`)
    hub.running = false
    hub.nextChatAt = Date.now() + (CHAT_INTERVAL_MIN + randomInt(-JITTER_MIN, JITTER_MIN)) * 60000
    logEvent(a, `следующий разговор в ${fmtMSK(hub.nextChatAt)} МСК`)
    return
  }
  scheduleStep(randomInt(MINI_DELAY_MIN, MINI_DELAY_MAX))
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
      if (id === HUB_ID && !hub.running) {
        hub.nextChatAt = Date.now() + 60000
        logEvent(a, `первый разговор через минуту, дальше каждые ~${CHAT_INTERVAL_MIN} мин`)
      }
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
      // запоминаем внутренние адреса (LID) из любых сообщений, включая свои
      const rjid = msg.key.remoteJid || ''
      const alt = msg.key.remoteJidAlt || ''
      if (rjid.endsWith('@lid') && alt.endsWith('@s.whatsapp.net')) {
        const pn = alt.split('@')[0]
        const key = `${a.id}:${pn}`
        if (!lidMap[key]) {
          lidMap[key] = rjid
          logEvent(a, `📌 запомнил адрес для ${pn}`)
        }
      }
      if (!msg.message || msg.key.fromMe) continue
      const ts = Number(msg.messageTimestamp || 0) * 1000
      if (ts && Date.now() - ts > 5 * 60 * 1000) continue
      logEvent(a, `входящее от ${rjid.split('@')[0]}`)
    }
  })
}

// ---------- ВЕБ-ПАНЕЛЬ ----------
const app = express()
app.use(express.urlencoded({ extended: true }))

function seedStatus() {
  return PARTNER_IDS.map(p => {
    const acc = accounts[p]
    if (!acc?.number) return `акк.${p}: —`
    return `акк.${p}: ${lidMap[`${HUB_ID}:${acc.number}`] ? '✅' : '❌'}`
  }).join(' · ')
}

function hubControls() {
  let status
  if (hub.running) {
    status = `▶ идёт разговор с аккаунтом ${hub.partner}: реплика ${hub.step + 1}/${hub.dialog.length}`
  } else if (hub.nextChatAt) {
    status = `⏳ следующий разговор в ${fmtMSK(hub.nextChatAt)} МСК`
  } else {
    status = '⏳ жду подключение аккаунтов'
  }
  const needSeed = PARTNER_IDS.some(p => accounts[p]?.number && !lidMap[`${HUB_ID}:${accounts[p].number}`])
  return `<div class="pair">
    <b>Центр: Аккаунт ${HUB_ID} → общается с ${PARTNER_IDS.join(', ')}</b>
    <p class="${hub.running ? 'ok' : 'wait'}">${status}</p>
    <p style="color:#8ab4f8">Адреса собеседников: ${seedStatus()}</p>
    ${needSeed ? '<p class="wait">❗ Для «знакомства» аккаунтов отправь вручную с телефона по одному сообщению: с аккаунта 1 → аккаунтам 2, 3 и 4</p>' : ''}
    <form method="post" action="/chat/start"><button>▶ Начать разговор сейчас</button></form>
    <form method="post" action="/chat/stop"><button class="red">⏹ Остановить</button></form>
  </div>`
}

function card(a) {
  let inner = `<h3>Аккаунт ${a.id} ${a.id === HUB_ID ? '<small style="color:#25D366">(центр)</small>' : ''}</h3>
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
  res.send(`<!DOCTYPE html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5"><title>WA Панель</title>
<style>
body{font-family:sans-serif;background:#111;color:#eee;margin:0;padding:16px}
.controls{margin-bottom:14px}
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
<div class="controls">${hubControls()}</div>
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

app.post('/chat/start', (req, res) => {
  const p = nextPartner()
  if (p) startChat(p)
  else logEvent(accounts[HUB_ID], 'нет подключённых собеседников')
  res.redirect('/')
})

app.post('/chat/stop', (req, res) => {
  stopChat()
  hub.nextChatAt = Date.now() + CHAT_INTERVAL_MIN * 60000
  res.redirect('/')
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log('Панель запущена на порту ' + PORT))

for (const id of ACCOUNT_IDS) {
  startAccount(id).catch(e => console.log(`Ошибка запуска acc${id}:`, e.message))
}

setInterval(() => {
  if (hub.running) return
  if (isQuietHours()) return
  if (!hub.nextChatAt || Date.now() < hub.nextChatAt) return
  if (!accounts[HUB_ID]?.number) return
  const p = nextPartner()
  if (p) {
    logEvent(accounts[HUB_ID], 'автозапуск разговора')
    startChat(p)
  } else {
    hub.nextChatAt = Date.now() + 60000
  }
}, 30000)

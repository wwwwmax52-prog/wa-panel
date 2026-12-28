import fs from 'fs'
import express from 'express'
import QRCode from 'qrcode'
import pino from 'pino'
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'

// ============ НАСТРОЙКИ ============
const ACCOUNT_IDS = [1, 2, 3, 4]
const HUB_ID = 1
const QUIET_ENABLED = false
const QUIET_START = 23
const QUIET_END = 7
const DAILY_LIMIT = 99999
const MINI_DELAY_MIN = 15
const MINI_DELAY_MAX = 75
const SEED_WINDOW_SEC = 120
const COOLDOWN_MIN_MS = 30000
const COOLDOWN_MAX_MS = 120000
const NOADDR_PENALTY_MS = 5 * 60000

const REACT_ENABLED = true
const REACT_MIN_MS = 2 * 60000
const REACT_MAX_MS = 8 * 60000
const REACT_MAX_AGE_MS = 5 * 60000
const EMOJIS = ['😂', '❤️', '👍', '🔥', '😍', '🤝', '🙏']

const WEEK_MS = 7 * 24 * 3600 * 1000

const TG_TOKEN = process.env.TG_TOKEN || ''
const TG_CHAT_ID = process.env.TG_CHAT_ID || ''
const PANEL_URL = (process.env.PANEL_URL || 'https://wa-panel-q190.onrender.com').replace(/\/$/, '')

const GH_TOKEN = process.env.GH_TOKEN || ''
const GH_OWNER = 'wwwwmax52-prog'
const GH_REPO = 'wa-panel'
const GH_FILE = 'stats.json'

const VOICE_ENABLED = true
const VOICE_EVERY_N_PAIRS = 3
let pairCounterForVoice = 0

const AI_DIALOGS = [
  'обсуждение футбольного матча вчера',
  'планы на выходные и поездка за город',
  'ремонт в квартире и выбор материалов',
  'новый сериал, который оба начали смотреть',
  'покупка нового телефона, советы по выбору',
  'как прошла рабочая неделя, устали оба',
  'готовка: обмен простыми рецептами',
  'машина: замена масла и поездка в сервис',
  'дача: урожай и что посадить в следующем году',
  'подарок на день рождения общему другу',
  'отпуск: море или горы, куда лучше поехать',
  'спортзал: мотивация ходить регулярно',
  'погода и когда уже наступит лето',
  'встреча выпускников, кто придёт',
  'дети и школа, как учатся',
  'рыбалка и последние новости',
  'книги: что почитать посоветовать',
  'кошки или собаки, у кого какие питомцы',
  'гаджеты и умный дом, стоит ли',
  'пятница и планы на вечер'
]
// ==================================

const MINI_DIALOGS = [
  ['Привет! Ты матч вчера смотрел?', 'Привет) Да, только конец успел. Красивый гол был в конце', 'Это точно! Я чуть с дивана не упал)', 'Ха-ха, представил. Ладно, рад поболтать, на работу побежал', 'Давай, удачи!'],
  ['Слушай, а ты плов готовить умеешь?', 'Более-менее) А что, хочешь рецепт?', 'Да, хочется нормальный сделать, а не как обычно', 'Секрет — хорошая морковь и не жалеть зиры. Скину рецепт вечером', 'О, буду ждать, спасибо!'],
  ['Йо! На дачу на выходных собираешься?', 'Привет! Да, надо грядки глянуть, всю неделю дождь был', 'У нас тоже всё мокрое. Прогноз обещает солнце в субботу', 'Отлично, тогда поеду. Теплицу хочу доделать наконец', 'Удачи! Я вот забор чинить буду, если что — зови помогу', 'Договорились!'],
  ['Привет! Ты на машине сегодня ездишь? Как дороги?', 'Привет. Ездил, всё нормально, только утром было скользко', 'Понял, спасибо. Я позже выезжаю, посмотрю что там', 'Аккуратнее на мосту, там яму так и не заасфальтировали', 'Спасибо за предупреждение!'],
  ['Ты сериал тот новый начал смотреть?', 'Нет ещё, а стоит?', 'Мне зашёл, первые серии затягивают. Осторожно, залипнешь)', 'Ха, тогда на выходных начну. Давно ничего нормального не было', 'Ну потом обсудим, мне интересно мнение'],
  ['Привет! Как неделя вообще, не завалили на работе?', 'Привет. Пока держусь, но пятница будет жаркая', 'Держись! Мне бы твоё спокойствие)', 'Ха-ха, это только с виду спокойствие. Ладно, побежал', 'Удачи, до связи!'],
  ['Слушай, а что там с нашими на выходных, есть идеи?', 'Привет) Думал просто в парк сходить, погода вроде хорошая будет', 'Мне подходит. С утра или после обеда?', 'Давай после обеда, утром дела есть', 'Договорились, созвонимся в пятницу', 'Окей!'],
  ['Йо, помнишь, как мы в прошлом году на рыбалку выбирались?', 'Ха, конечно! Ты же тогда телефон чуть не утопил', 'Не напоминай)) Это была волна, я ни при чём', 'Конечно-конечно) Надо повторить этим летом', 'Однозначно! Возьму waterproof чехол теперь', 'Вот это правильный подход))'],
  ['Привет!', 'Привет! Как дела?', 'Нормально, а у тебя?', 'Да вроде ничего)', 'Ну и отлично!'],
  ['Как дела?', 'Отлично! Ты как?', 'Тоже неплохо, спасибо)', 'Рад слышать!'],
  ['Пойдёшь завтра на встречу?', 'Да, конечно!', 'Отлично, тогда до завтра', 'Договорились!'],
  ['Есть минутка?', 'Привет! Да, слушаю', 'Хотел спросить насчёт пятницы', 'А, помню! Давай вечером обсудим', 'Договорились, до вечера'],
  ['Слушай, спасибо за вчера!', 'Да не за что, обращайся', 'Очень выручил)', 'Рад помочь!'],
  ['Ну что, как настроение?', 'Бодрое! А у тебя?', 'Тоже живой))', 'Ну и отлично, так держать'],
  ['Ты свободен сегодня вечером?', 'Привет! Да, а что?', 'Думал в кино сходить', 'О, отличная идея, я за!'],
  ['Привет, ты где?', 'Дома, а что?', 'Забыл у тебя книгу, заеду?', 'Да, конечно, заходи'],
  ['Как выходные прошли?', 'Отлично, отдыхал!', 'А я всю субботу с машиной возился', 'Понимаю, сам так в прошлый раз))'],
  ['Удачи сегодня!', 'Спасибо! Буду стараться)', 'Уверен, всё получится'],
  ['Привет! Давно не виделись', 'Привет, да, всё некогда было', 'Надо бы на неделе встретиться', 'Давай, напиши, как освободишься', 'Окей!'],
  ['Ты новости смотрел?', 'А что случилось?', 'Да так, ничего серьёзного, просто интересно)', 'Ну, расскажешь при встрече', 'Договорились!'],
  ['Слушай, а ты пельмени сам лепишь или покупные?', 'Ха, конечно покупные, некогда возиться', 'Я вот на выходных налепил, с мужиками)', 'Вот это подход! Уважаю'],
  ['Привет! Что делаешь?', 'Привет) Работаю потихоньку, а ты?', 'Да тоже самое, скучно)', 'Держись, скоро выходные!']
]

// ============ СОСТОЯНИЕ ============
const accounts = {}
for (const id of ACCOUNT_IDS) {
  accounts[id] = {
    id,
    sock: null,
    qr: null,
    qrBuffer: null,
    pairCode: null,
    status: 'запуск...',
    number: null,
    counter: 0,
    lastReset: Date.now(),
    events: [],
    busy: false,
    pairId: null,
    waitingSince: Date.now(),
    cooldownUntil: 0,
    lastPair: null,
    lastMsgAt: 0,
    lastReactAt: 0,
    inbox: [],
    weekStart: Date.now(),
    weekMessages: 0,
    weekReactions: 0,
    weekChats: new Set(),
    daySent: 0,
    dayReceived: 0,
    online: false,
    wasConnected: false,
    reconnecting: false,
    lastReconnectAt: 0
  }
}

const pairs = new Map()
let pairCounter = 1
const addr = {}
const seed = { partner: null, until: 0 }
let lastTgReport = Date.now()
let enginePaused = false

// ============ TELEGRAM ============
const tgLastSent = {}
async function tgSend(text) {
  if (!TG_TOKEN || !TG_CHAT_ID) return
  const now = Date.now()
  if (tgLastSent[text] && now - tgLastSent[text] < 60000) return
  tgLastSent[text] = now
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT_ID, text })
    })
  } catch (e) {}
}

async function tgSendPhotoQr(accId) {
  if (!TG_TOKEN || !TG_CHAT_ID) return
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendPhoto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        photo: `${PANEL_URL}/qr/${accId}.png?t=${Date.now()}`,
        caption: `📱 QR аккаунта ${accId}\nWhatsApp → Настройки → Связанные устройства. QR живёт ~60 сек и обновляется сам.`
      })
    })
  } catch (e) {}
}

async function tgSendWithButtons(text, buttons) {
  if (!TG_TOKEN || !TG_CHAT_ID) return
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT_ID, text, ...buttons })
    })
  } catch (e) {}
}

async function tgAnswerCallback(callbackId) {
  if (!callbackId) return
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackId })
    })
  } catch (e) {}
}

let tgOffset = 0
async function tgPoll() {
  if (!TG_TOKEN) return
  try {
    const resp = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/getUpdates?offset=${tgOffset}&timeout=25&limit=10`)
    const data = await resp.json()
    if (!data.ok || !data.result?.length) return
    for (const upd of data.result) {
      tgOffset = upd.update_id + 1
      if (upd.callback_query) {
        if (String(upd.callback_query.from.id) !== String(TG_CHAT_ID)) continue
        await handleTgCallback(upd.callback_query.data, upd.callback_query.id)
        continue
      }
      const msg = upd.message
      if (!msg || !msg.text) continue
      if (String(msg.chat.id) !== String(TG_CHAT_ID)) continue
      await handleTgCommand(msg.text.trim())
    }
  } catch (e) {}
}

const TG_MAIN_MENU = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '📊 Статистика', callback_data: 'stats' }, { text: '📋 Статус', callback_data: 'status' }],
      [{ text: '▶ Старт прогрева', callback_data: 'resume' }, { text: '⏹ Стоп прогрева', callback_data: 'pause' }],
      [{ text: '🔀 Перемешать пары', callback_data: 'shuffle' }, { text: '▶ Спаррить сейчас', callback_data: 'force' }],
      [{ text: '📱 QR и подключение', callback_data: 'qrmenu' }, { text: '❓ Помощь', callback_data: 'help' }]
    ]
  }
}

function accountButtons(prefix) {
  const rows = []
  let row = []
  for (const id of ACCOUNT_IDS) {
    row.push({ text: `Акк ${id}`, callback_data: `${prefix}${id}` })
    if (row.length === 5) { rows.push(row); row = [] }
  }
  if (row.length) rows.push(row)
  rows.push([{ text: '⬅️ Назад', callback_data: 'menu' }])
  return { reply_markup: { inline_keyboard: rows } }
}

async function tgSendMenu(text = '📱 Главное меню') {
  await tgSendWithButtons(text, TG_MAIN_MENU)
}

async function tgPairFree() {
  for (const id of ACCOUNT_IDS) {
    if (!accounts[id].busy) accounts[id].cooldownUntil = 0
  }
  for (let i = 0; i < Math.floor(ACCOUNT_IDS.length / 2); i++) {
    await tryAutoPair()
  }
}

async function handleTgCallback(data, callbackId) {
  await tgAnswerCallback(callbackId)
  if (data === 'menu') { await tgSendMenu(); return }
  if (data === 'help') {
    await tgSend(`🤖 Команды и кнопки:
/status — все аккаунты
/qr N — QR аккаунта N (фото)
/pair N номер — код связи
/resume, /stop — прогрев
/shuffle — перемешать пары
/force — спаррить сейчас
/stats — статистика
/reset N — сброс сессии
/seed N — знакомство
/menu — это меню`)
    return
  }
  if (data === 'status') { await handleTgCommand('/status'); return }
  if (data === 'stats') { await handleTgCommand('/stats'); return }
  if (data === 'shuffle') {
    if (enginePaused) { await tgSend('⏸ Прогрев на паузе. Сначала нажми «Старт прогрева».'); return }
    for (const id of [...pairs.keys()]) stopPair(id, 'перемешивание (TG)')
    await tgPairFree()
    await tgSend(`🔀 Пары перемешаны. Активных пар: ${pairs.size}`)
    return
  }
  if (data === 'force') {
    if (enginePaused) { await tgSend('⏸ Прогрев на паузе. Сначала нажми «Старт прогрева».'); return }
    await tgPairFree()
    await tgSend(`▶ Запустил спарринг. Активных пар: ${pairs.size}`)
    return
  }
  if (data === 'pause') {
    enginePaused = true
    for (const id of [...pairs.keys()]) stopPair(id, 'пауза (TG)')
    logEvent(accounts[HUB_ID], '⏸ прогрев на паузе (TG)')
    await tgSend('⏸ Прогрев остановлен. Аккаунты онлайн, QR не слетит.')
    return
  }
  if (data === 'resume') {
    enginePaused = false
    logEvent(accounts[HUB_ID], '▶ прогрев возобновлён (TG)')
    await tgSend('▶ Прогрев запущен')
    await tgPairFree()
    return
  }
  if (data === 'qrmenu') {
    await tgSendWithButtons('📱 Выбери аккаунт:', accountButtons('qr_'))
    return
  }
  if (data.startsWith('qr_')) {
    const id = +data.slice(3)
    const a = accounts[id]
    if (!a) { await tgSend('Нет такого аккаунта.'); return }
    const buttons = {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 QR заново', callback_data: `qr_${id}` }],
          [{ text: '🔑 Сбросить сессию', callback_data: `reset_${id}` }],
          [{ text: '⬅️ Назад', callback_data: 'qrmenu' }]
        ]
      }
    }
    if (a.number) {
      await tgSendWithButtons(`Акк ${id} уже подключён (${a.number}) ✅`, buttons)
      return
    }
    if (!a.qrBuffer) {
      await tgSendWithButtons(`У аккаунта ${id} пока нет QR. Подожди 15 сек и нажми снова.`, buttons)
      return
    }
    await tgSendPhotoQr(id)
    await tgSendWithButtons(`Аккаунт ${id} — что сделать?`, buttons)
    return
  }
  if (data.startsWith('reset_')) {
    const id = +data.slice(6)
    const a = accounts[id]
    if (!a) { await tgSend('Нет такого аккаунта.'); return }
    if (a.pairId) stopPair(a.pairId, 'сброс (TG)')
    try { a.sock?.end(undefined) } catch (e) {}
    wipeSession(id)
    a.number = null
    a.qr = null
    a.qrBuffer = null
    a.wasConnected = false
    logEvent(a, '🔑 сброс сессии (TG)')
    await tgSend(`🔑 Акк ${id}: сессия сброшена. Новый QR через ~15 сек.`)
    setTimeout(() => startAccount(id), 2000)
    return
  }
}

async function handleTgCommand(text) {
  const parts = text.trim().split(/\s+/)
  const cmd = parts[0].toLowerCase().split('@')[0]
  const arg1 = parts[1]
  const arg2 = parts.slice(2).join('')

  if (cmd === '/menu' || cmd === '/start') { await tgSendMenu(); return }
  if (cmd === '/help') { await handleTgCallback('help'); return }
  if (cmd === '/stop') { await handleTgCallback('pause'); return }
  if (cmd === '/resume') { await handleTgCallback('resume'); return }
  if (cmd === '/shuffle') { await handleTgCallback('shuffle'); return }
  if (cmd === '/force') { await handleTgCallback('force'); return }
  if (cmd === '/qr') { await handleTgCallback(arg1 ? 'qr_' + (+arg1) : 'qrmenu'); return }
  if (cmd === '/reset') { await handleTgCallback('reset_' + (+arg1 || 0)); return }

  if (cmd === '/status') {
    const lines = ['📱 Статус аккаунтов:']
    for (const id of ACCOUNT_IDS) {
      const a = accounts[id]
      if (!a.number) { lines.push(`Акк ${id}: ${a.status}`); continue }
      let st
      if (a.busy && a.pairId && pairs.has(a.pairId)) {
        const p = pairs.get(a.pairId)
        const partner = p.aId === id ? p.bId : p.aId
        st = `🔄 пара с ${partner} (${p.step + 1}/${p.dialog.length})${p.isAI ? ' 🤖' : ''}${p.voicePair ? ' 🎙' : ''}`
      } else if (Date.now() < (a.cooldownUntil || 0)) {
        st = `💤 отдых до ${fmtMSK(a.cooldownUntil)}`
      } else {
        st = '⏳ свободен'
      }
      lines.push(`Акк ${id}: ${a.number} · ${st} · ↗${a.daySent} ↙${a.dayReceived} сегодня`)
    }
    lines.push(`⚙️ Прогрев: ${enginePaused ? '⏸ пауза' : '▶ работает'}`)
    lines.push(`🔄 Активных пар: ${pairs.size}`)
    await tgSend(lines.join('\n'))
    return
  }

  if (cmd === '/pair') {
    const id = +arg1
    const phone = arg2.replace(/\D/g, '')
    const a = accounts[id]
    if (!a || !phone) { await tgSend('Формат: /pair 3 79001234567'); return }
    try {
      if (!a.sock) throw new Error('аккаунт ещё не запущен')
      const code = await a.sock.requestPairingCode(phone)
      await tgSend(`🔗 Код связи для акк ${id}:\n\n${code}\n\nWhatsApp → Связанные устройства → «Связать по номеру телефона» → номер ${phone} и этот код.`)
    } catch (e) {
      await tgSend('Ошибка: ' + e.message)
    }
    return
  }

  if (cmd === '/stats') {
    let msgs = 0, reacts = 0, chats = 0
    const lines = ['📊 Статистика за неделю:']
    for (const id of ACCOUNT_IDS) {
      const a = accounts[id]
      if (!a.number) continue
      msgs += a.weekMessages
      reacts += a.weekReactions
      chats += a.weekChats.size
      lines.push(`Акк ${id}: 📨 ${a.weekMessages} · ⭐ ${a.weekReactions} · 💬 чатов ${a.weekChats.size}`)
    }
    lines.push(`Всего: 📨 ${msgs} · ⭐ ${reacts} · 💬 ${chats}`)
    await tgSend(lines.join('\n'))
    return
  }

  if (cmd === '/seed') {
    const p = +arg1
    if (!accounts[p] || p === HUB_ID) { await tgSend('Укажи номер: /seed 3'); return }
    seed.partner = p
    seed.until = Date.now() + SEED_WINDOW_SEC * 1000
    await tgSend(`🔗 Режим знакомства с акк ${p}.\nОтправь с телефона сообщение между акк ${p} и акк ${HUB_ID} в течение ${SEED_WINDOW_SEC} сек.`)
    return
  }

  await tgSendMenu('Не понял. Вот меню:')
}

// ============ ХЕЛПЕРЫ ============
function logEvent(a, text) {
  if (!a) return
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
function agoText(ts) {
  const sec = Math.round((Date.now() - ts) / 1000)
  if (sec < 60) return `${sec} сек`
  if (sec < 3600) return `${Math.round(sec / 60)} мин`
  return `${Math.round(sec / 3600)} ч`
}
function checkReset(a) {
  const today = new Date().toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
  if (a.lastResetDay !== today) {
    a.counter = 0
    a.lastResetDay = today
  }
  if (Date.now() - a.weekStart > WEEK_MS) {
    a.weekStart = Date.now()
    a.weekMessages = 0
    a.weekReactions = 0
    a.weekChats = new Set()
  }
}
function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1))
}
function ownerOf(jid) {
  return Object.keys(addr).find(ph => addr[ph] === jid)
}
function learnAddress(phone, jid, whoId) {
  if (!phone || !jid || !jid.includes('@')) return
  const owner = ownerOf(jid)
  if (owner && owner !== phone) return
  if (addr[phone] === jid) return
  addr[phone] = jid
  logEvent(accounts[whoId], `📌 адрес ${phone} запомнен`)
}
function pickDialog() {
  return MINI_DIALOGS[randomInt(0, MINI_DIALOGS.length - 1)]
}
function candidatesFor(targetAcc) {
  const list = []
  if (addr[targetAcc.number]) list.push(addr[targetAcc.number])
  list.push(`${targetAcc.number}@s.whatsapp.net`)
  return [...new Set(list)]
}
function rememberInbox(acc, jid, msgId) {
  if (!acc || !jid || !msgId) return
  acc.inbox.push({ jid, msgId, ts: Date.now() })
  acc.inbox = acc.inbox.slice(-10)
}
function wipeSession(id) {
  try { fs.rmSync(`./auth_${id}`, { recursive: true, force: true }) } catch (e) {}
}

async function reconnectAccount(id) {
  const a = accounts[id]
  if (!a || a.reconnecting) return
  // не чаще раза в 2 минуты на аккаунт
  if (Date.now() - a.lastReconnectAt < 120000) return
  a.reconnecting = true
  a.lastReconnectAt = Date.now()
  a.online = false
  logEvent(a, '🔄 переподключаю (соединение умерло)...')
  if (a.pairId) stopPair(a.pairId, 'переподключение')
  try { a.sock?.end(undefined) } catch (e) {}
  setTimeout(async () => {
    try { await startAccount(id) } catch (e) {}
    a.reconnecting = false
  }, 3000)
}

// ============ ОТПРАВКА ============
async function trySend(speaker, targetAcc, text, asVoice) {
  if (!speaker?.sock) return null
  for (const jid of candidatesFor(targetAcc)) {
    try {
      await speaker.sock.sendPresenceUpdate(asVoice ? 'recording' : 'composing', jid)

      if (asVoice) {
        const audio = await makeVoice(text)
        if (audio) {
          const secs = Math.max(2, Math.round(text.length / 14))
          await speaker.sock.sendMessage(jid, {
            audio,
            ptt: true,
            seconds: secs,
            mimetype: 'audio/mpeg'
          })
          speaker.lastMsgAt = Date.now()
          checkReset(speaker)
          speaker.weekMessages++
          speaker.daySent++
          speaker.weekChats.add(jid)
          return jid
        }
      }

      await new Promise(r => setTimeout(r, 1200 + Math.random() * 1800))
      await speaker.sock.sendMessage(jid, { text })
      speaker.lastMsgAt = Date.now()
      checkReset(speaker)
      speaker.weekMessages++
      speaker.daySent++
      speaker.weekChats.add(jid)
      return jid
    } catch (e) {
      console.log(`ACC${speaker.id}: попытка на ${jid.split('@')[1]} не удалась: ${e.message}`)
      if (/connection|timeout|closed|disconn|ECONN|stream/i.test(e.message)) {
        reconnectAccount(speaker.id)
        return null
      }
    }
  }
  return null
}

// ============ ГОЛОСОВЫЕ (Google TTS) ============
async function makeVoice(text) {
  try {
    const clean = text.replace(/[«»"']/g, '').slice(0, 180)
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ru&q=${encodeURIComponent(clean)}`
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(30000)
    })
    if (!resp.ok) { console.log('VOICE: статус', resp.status); return null }
    const buf = Buffer.from(await resp.arrayBuffer())
    if (buf.length < 2000) { console.log('VOICE: файл слишком маленький'); return null }
    console.log('VOICE: озвучка готова,', Math.round(buf.length / 1024), 'КБ')
    return buf
  } catch (e) {
    console.log('VOICE ошибка:', e.message)
    return null
  }
}

// ============ НЕЙРОСЕТЬ (Pollinations) ============
let lastAIRequest = 0
const AI_MIN_INTERVAL_MS = 50000

async function generateAIDialog() {
  try {
    const sinceLast = Date.now() - lastAIRequest
    if (sinceLast < AI_MIN_INTERVAL_MS) {
      const waitMs = AI_MIN_INTERVAL_MS - sinceLast
      console.log(`AI: очередь, жду ${Math.round(waitMs / 1000)} сек`)
      await new Promise(r => setTimeout(r, waitMs))
    }
    const topic = AI_DIALOGS[randomInt(0, AI_DIALOGS.length - 1)]
    console.log('AI: генерирую диалог на тему:', topic)
    const prompt = `Придумай короткий диалог ДВУХ знакомых мужчин на тему «${topic}». Правила: строго 6 реплик, реплики чередуются (1-я говорит первый, 2-я второй и т.д.). Разговорный русский язык, реплики короткие (1-2 предложения), как в реальном WhatsApp: можно смайлики вроде «))» и «)», без канцелярита, без обращений по имени. Ответ верни ТОЛЬКО как JSON-массив из 6 строк, без пояснений.`
    let resp = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, {
      signal: AbortSignal.timeout(60000)
    })
    console.log('AI: ответ, статус', resp.status)
    lastAIRequest = Date.now()
    if (resp.status === 402) {
      const errText = await resp.text()
      const waitMatch = errText.match(/wait (\d+) seconds/)
      const waitSec = waitMatch ? +waitMatch[1] + 5 : 50
      console.log(`AI: лимит, повтор через ${waitSec} сек`)
      await new Promise(r => setTimeout(r, waitSec * 1000))
      resp = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, {
        signal: AbortSignal.timeout(60000)
      })
      console.log('AI: повтор, статус', resp.status)
      lastAIRequest = Date.now()
    }
    const text = await resp.text()
    const jsonMatch = text.match(/\[[\s\S]*\]/)
    if (!jsonMatch) { console.log('AI: нет JSON'); return null }
    const arr = JSON.parse(jsonMatch[0])
    if (!Array.isArray(arr) || arr.length < 4) { console.log('AI: короткий массив'); return null }
    console.log('AI: диалог сгенерирован ✅')
    return arr.map(s => String(s).slice(0, 200))
  } catch (e) {
    console.log('AI-генерация не удалась:', e.message)
    return null
  }
}

// ============ РЕАКЦИИ ============
async function maybeReact() {
  if (!REACT_ENABLED) return
  if (enginePaused) return
  if (isQuietHours()) return
  const now = Date.now()
  for (const id of ACCOUNT_IDS) {
    const a = accounts[id]
    if (!a.sock || !a.number || !a.online) continue
    if (now - a.lastReactAt < randomInt(REACT_MIN_MS, REACT_MAX_MS)) continue
    const candidates = a.inbox.filter(m => now - m.ts <= REACT_MAX_AGE_MS)
    if (!candidates.length) continue
    const target = candidates[randomInt(0, candidates.length - 1)]
    const emoji = EMOJIS[randomInt(0, EMOJIS.length - 1)]
    try {
      await a.sock.sendMessage(target.jid, {
        react: { text: emoji, key: { remoteJid: target.jid, id: target.msgId, fromMe: false } }
      })
      a.lastReactAt = now
      checkReset(a)
      a.weekReactions++
      a.weekChats.add(target.jid)
      logEvent(a, `⭐ реакция ${emoji} поставлена`)
      a.inbox = a.inbox.filter(m => m.msgId !== target.msgId)
    } catch (e) {
      a.lastReactAt = now - REACT_MIN_MS / 2
    }
  }
}

// ============ ПАРЫ / ОЧЕРЕДЬ ============
function getFreeAccounts() {
  const now = Date.now()
  return ACCOUNT_IDS
    .map(id => accounts[id])
    .filter(a => a.number && a.sock && a.online && !a.busy && now >= (a.cooldownUntil || 0))
    .sort((a, b) => (a.waitingSince || 0) - (b.waitingSince || 0))
}

async function tryAutoPair() {
  if (enginePaused) return
  if (isQuietHours()) return
  const free = getFreeAccounts()
  while (free.length >= 2) {
    const a = free.shift()
    let bIdx = free.findIndex(x => a.lastPair !== x.id)
    if (bIdx === -1) bIdx = 0
    const b = free.splice(bIdx, 1)[0]
    await startPair(a.id, b.id)
  }
}

async function shufflePairs() {
  for (const id of [...pairs.keys()]) stopPair(id, 'перемешивание')
  for (const id of ACCOUNT_IDS) accounts[id].cooldownUntil = 0
  const free = getFreeAccounts().sort(() => Math.random() - 0.5)
  while (free.length >= 2) {
    const a = free.shift()
    let bIdx = free.findIndex(x => a.lastPair !== x.id)
    if (bIdx === -1) bIdx = 0
    const b = free.splice(bIdx, 1)[0]
    await startPair(a.id, b.id)
  }
  logEvent(accounts[HUB_ID], '🔀 партнёры перемешаны')
}

async function startPair(aId, bId) {
  const a = accounts[aId], b = accounts[bId]
  if (!a || !b || a.busy || b.busy) return null
  if (!a.sock || !b.sock || !a.number || !b.number || !a.online || !b.online) return null
  a.busy = true; b.busy = true
  try {
    const pairId = pairCounter++
    let dialog = await generateAIDialog()
    const isAI = !!dialog
    if (!dialog) dialog = pickDialog()
    pairCounterForVoice++
    const voicePair = VOICE_ENABLED && (pairCounterForVoice % VOICE_EVERY_N_PAIRS === 0)
    const pair = { id: pairId, aId, bId, dialog, step: 0, running: true, isAI, voicePair }
    pairs.set(pairId, pair)
    a.pairId = pairId
    b.pairId = pairId
    a.lastPair = bId
    b.lastPair = aId
    logEvent(a, `▶ пара с акк ${bId} (id=${pairId}, ${dialog.length} реплик${isAI ? ', 🤖 AI' : ''}${voicePair ? ', 🎙 голос' : ''})`)
    logEvent(b, `▶ пара с акк ${aId} (id=${pairId})`)
    scheduleStep(pairId, randomInt(5, 20))
    return pairId
  } catch (e) {
    a.busy = false; b.busy = false
    logEvent(a, 'ошибка создания пары: ' + e.message)
    return null
  }
}

function stopPair(pairId, reason) {
  const pair = pairs.get(pairId)
  if (!pair) return
  pairs.delete(pairId)
  const a = accounts[pair.aId], b = accounts[pair.bId]
  const extra = reason === 'нет адреса' ? NOADDR_PENALTY_MS : 0
  const now = Date.now()
  for (const acc of [a, b]) {
    if (!acc) continue
    acc.busy = false
    acc.pairId = null
    acc.waitingSince = now
    acc.cooldownUntil = now + randomInt(COOLDOWN_MIN_MS, COOLDOWN_MAX_MS) + extra
    const wait = acc.cooldownUntil - now
    if (wait > 100) setTimeout(() => tryAutoPair(), wait + 200)
  }
  if (a) logEvent(a, `⏹ пара с ${pair.bId} (${reason || 'завершено'})`)
}

function scheduleStep(pairId, delaySec) {
  const pair = pairs.get(pairId)
  if (!pair || !pair.running) return
  if (pair.stepTimer) clearTimeout(pair.stepTimer)
  pair.stepTimer = setTimeout(() => sendStep(pairId), delaySec * 1000)
}

async function sendStep(pairId) {
  const pair = pairs.get(pairId)
  if (!pair || !pair.running) return
  // защита от параллельных шагов (двойных таймеров после реконнектов)
  if (pair.stepLock) return
  pair.stepLock = true
  try {
    await doSendStep(pairId)
  } finally {
    pair.stepLock = false
  }
}

async function doSendStep(pairId) {
  const pair = pairs.get(pairId)
  if (!pair || !pair.running) return
  const a = accounts[pair.aId], b = accounts[pair.bId]
  if (!a.sock || !b?.sock || !a.online || !b.online) {
    logEvent(a, 'пауза: кто-то не в сети')
    scheduleStep(pairId, 120)
    return
  }
  if (isQuietHours()) { stopPair(pairId, 'тихие часы'); return }
  checkReset(a); checkReset(b)
  if (a.counter >= DAILY_LIMIT || b.counter >= DAILY_LIMIT) {
    stopPair(pairId, 'дневной лимит')
    return
  }
  const text = pair.dialog[pair.step]
  const speaker = (pair.step % 2 === 0) ? a : b
  const listener = (pair.step % 2 === 0) ? b : a
  const asVoice = pair.voicePair && (pair.step % 3 === 1)
  const usedJid = await trySend(speaker, listener, text, asVoice)
  if (!usedJid) {
    logEvent(speaker, `❌ не смог отправить акк ${listener.id}`)
    stopPair(pairId, 'нет адреса')
    return
  }
  if (!addr[listener.number]) addr[listener.number] = usedJid
  speaker.counter++
  logEvent(speaker, `↗ ${listener.id}: «${text.slice(0, 30)}…»${asVoice ? ' 🎙' : ''}`)
  pair.step++
  if (pair.step >= pair.dialog.length) {
    stopPair(pairId, 'завершён')
    return
  }
  scheduleStep(pairId, randomInt(MINI_DELAY_MIN, MINI_DELAY_MAX))
}

// ============ ЗАПУСК АККАУНТОВ ============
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
      try {
        a.qr = await QRCode.toDataURL(qr)
        a.qrBuffer = await QRCode.toBuffer(qr, { type: 'png' })
      } catch (e) {}
      a.pairCode = null
      a.status = 'Сканируй QR'
      logEvent(a, 'жду QR')
    }
    if (connection === 'open') {
      a.online = true
      a.status = 'Подключён ✅'
      a.qr = null
      a.qrBuffer = null
      a.number = sock.user.id.split(':')[0]
      a.waitingSince = Date.now()
      logEvent(a, `подключён, номер ${a.number}`)
      // уведомление только при ПЕРВОМ подключении сессии
      if (!a.wasConnected) {
        tgSend(`✅ Акк ${id} подключён: ${a.number}`)
        a.wasConnected = true
      }
      setTimeout(() => tryAutoPair(), 5000)
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      a.online = false
      a.status = 'Отключён'
      if (a.pairId) stopPair(a.pairId, 'аккаунт отключён')
      logEvent(a, `соединение закрыто, код ${code}`)
      if (code !== 401) {
        setTimeout(() => startAccount(id), 5000)
      } else {
        a.status = 'Вышел — создаю новый QR...'
        a.number = null
        wipeSession(id)
        if (a.wasConnected) {
          tgSend(`❌ Акк ${id} вышел. Новый QR: /qr ${id}`)
          a.wasConnected = false
        }
        setTimeout(() => startAccount(id), 3000)
      }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      const rjid = msg.key.remoteJid || ''
      const alt = msg.key.remoteJidAlt || ''
      if (msg.message) a.lastMsgAt = Date.now()
      if (!msg.key.fromMe && msg.key.id) rememberInbox(a, rjid, msg.key.id)
      if (rjid.endsWith('@lid') && alt.endsWith('@s.whatsapp.net')) learnAddress(alt.split('@')[0], rjid, a.id)
      if (rjid.endsWith('@s.whatsapp.net') && alt.endsWith('@lid')) learnAddress(rjid.split('@')[0], alt, a.id)
      if (seed.partner && Date.now() < seed.until) {
        const P = accounts[seed.partner]
        const H = accounts[HUB_ID]
        if (a.id === HUB_ID && P?.number) learnAddress(P.number, rjid, HUB_ID)
        if (a.id === seed.partner && H?.number) learnAddress(H.number, rjid, a.id)
        if (P?.number && H?.number && addr[P.number] && addr[H.number]) {
          logEvent(H, `✅ знакомство с акк ${seed.partner} завершено`)
          tgSend(`🔗 Знакомство акк ${seed.partner} завершено ✅`)
          seed.partner = null
        }
      }
      if (!msg.message || msg.key.fromMe) continue
      const ts = Number(msg.messageTimestamp || 0) * 1000
      if (ts && Date.now() - ts > 5 * 60 * 1000) continue
      checkReset(a)
      a.weekMessages++
      a.dayReceived++
      if (rjid) a.weekChats.add(rjid)
      logEvent(a, `входящее от ${rjid.split('@')[0]}`)
    }
  })
}

// ============ СТАТИСТИКА (GitHub) ============
async function statsLoad() {
  try {
    const resp = await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${GH_FILE}`, {
      headers: { 'Authorization': `token ${GH_TOKEN}`, 'User-Agent': 'wa-panel' }
    })
    if (!resp.ok) { console.log('STATS: файла ещё нет'); return }
    const data = await resp.json()
    const saved = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'))
    for (const id of ACCOUNT_IDS) {
      const s = saved[id]
      if (s && accounts[id].number) {
        accounts[id].daySent = s.sent || 0
        accounts[id].dayReceived = s.received || 0
      }
    }
    console.log('STATS: загружена из GitHub ✅')
  } catch (e) {
    console.log('STATS ошибка загрузки:', e.message)
  }
}

async function statsSave() {
  if (!GH_TOKEN) return
  try {
    const toSave = {}
    for (const id of ACCOUNT_IDS) {
      toSave[id] = { sent: accounts[id].daySent, received: accounts[id].dayReceived }
    }
    let sha = null
    const getResp = await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${GH_FILE}`, {
      headers: { 'Authorization': `token ${GH_TOKEN}`, 'User-Agent': 'wa-panel' }
    })
    if (getResp.ok) sha = (await getResp.json()).sha
    await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${GH_FILE}`, {
      method: 'PUT',
      headers: { 'Authorization': `token ${GH_TOKEN}`, 'User-Agent': 'wa-panel', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'stats update',
        content: Buffer.from(JSON.stringify(toSave)).toString('base64'),
        ...(sha ? { sha } : {})
      })
    })
  } catch (e) {
    console.log('STATS ошибка сохранения:', e.message)
  }
}

// ============ ВЕБ-ПАНЕЛЬ ============
const app = express()
app.use(express.urlencoded({ extended: true }))

app.get('/qr/:id.png', (req, res) => {
  const a = accounts[+req.params.id]
  if (!a?.qrBuffer) { res.status(404).send('QR не готов'); return }
  res.set('Content-Type', 'image/png')
  res.send(a.qrBuffer)
})

app.get('/testtg', async (req, res) => {
  let sendResult = 'не выполнено'
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT_ID, text: '🔧 Тест отправки — всё работает!' })
    })
    const d = await r.json()
    sendResult = d.ok ? 'успех ✅' : 'ошибка: ' + JSON.stringify(d).slice(0, 200)
  } catch (e) {
    sendResult = 'fetch упал: ' + e.message
  }
  res.send(`<pre>TOKEN: ${TG_TOKEN ? 'установлен' : 'НЕТ ❌'}\nCHAT_ID: ${TG_CHAT_ID || 'НЕТ ❌'}\nОтправка: ${sendResult}</pre>`)
})

function weeklyTotalsHTML() {
  let msgs = 0, reacts = 0, chats = 0
  for (const id of ACCOUNT_IDS) {
    const a = accounts[id]
    msgs += a.weekMessages
    reacts += a.weekReactions
    chats += a.weekChats.size
  }
  return `за неделю: 📨 сообщений <b>${msgs}</b> · ⭐ реакций <b>${reacts}</b> · 💬 чатов <b>${chats}</b>`
}

function activePairsHTML() {
  if (pairs.size === 0) return `<p class="wait">Нет активных пар</p>`
  let html = ''
  for (const p of pairs.values()) {
    html += `<div class="pair-row">
      <span class="ok">🔄 Пара #${p.id}: Акк ${p.aId} ↔ Акк ${p.bId}${p.isAI ? ' 🤖' : ''}${p.voicePair ? ' 🎙' : ''}</span>
      <span class="wait">реплика ${p.step + 1}/${p.dialog.length}</span>
    </div>`
  }
  return html
}

function queueHTML() {
  const free = getFreeAccounts()
  if (!free.length) return `<p class="wait">Очередь пуста</p>`
  const now = Date.now()
  return free.map(a => {
    const cd = a.cooldownUntil && now < a.cooldownUntil
      ? ` (отдых до ${fmtMSK(a.cooldownUntil)})`
      : ` (ждёт с ${fmtMSK(a.waitingSince)})`
    return `<div>Акк ${a.id}${cd}</div>`
  }).join('')
}

function seedControls() {
  const rows = ACCOUNT_IDS.filter(id => id !== HUB_ID).map(p => {
    const acc = accounts[p]
    let st
    if (!acc?.number) st = '<span class="wait">не подключён</span>'
    else if (addr[acc.number]) st = '<span class="ok">✅ адрес известен</span>'
    else st = '<span class="wait">❌ адрес неизвестен</span>'
    const btn = acc?.number
      ? `<form method="post" action="/seed/${p}" style="display:inline"><button style="width:auto;padding:4px 10px">${addr[acc.number] ? '🔄' : '🔗'} Знакомство</button></form>`
      : ''
    return `<div class="seed"><span>Акк ${p}: ${st}</span> ${btn}</div>`
  }).join('')
  return `<div class="pair"><b>🔗 Знакомство (адреса)</b>${rows}</div>`
}

function card(a) {
  let inner = `<h3>Аккаунт ${a.id} ${a.id === HUB_ID ? '<small style="color:#25D366">(центр)</small>' : ''}</h3>
  <p class="${a.status.includes('✅') ? 'ok' : 'wait'}">${a.status}</p>`
  if (a.number) {
    let state
    if (a.busy && a.pairId && pairs.has(a.pairId)) {
      const pair = pairs.get(a.pairId)
      const partnerId = pair.aId === a.id ? pair.bId : pair.aId
      state = `<span class="ok">🔄 в паре с акк ${partnerId} (реплика ${pair.step + 1}/${pair.dialog.length})${pair.isAI ? ' 🤖' : ''}${pair.voicePair ? ' 🎙' : ''}</span>`
    } else if (a.cooldownUntil && Date.now() < a.cooldownUntil) {
      state = `<span class="wait">💤 отдых до ${fmtMSK(a.cooldownUntil)}</span>`
    } else {
      state = `<span class="wait">⏳ свободен</span>`
    }
    inner += `<p>📞 ${a.number} · реплик: ${a.counter}/${DAILY_LIMIT}</p>`
    inner += `<p>📅 сегодня: ↗ отправлено ${a.daySent} · ↙ получено ${a.dayReceived}</p>`
    if (a.lastMsgAt) inner += `<p>💬 последнее сообщение: ${agoText(a.lastMsgAt)} назад</p>`
    if (a.lastReactAt) inner += `<p>⭐ последняя реакция: ${agoText(a.lastReactAt)} назад</p>`
    inner += `<p>📊 за неделю: 📨 ${a.weekMessages} · ⭐ ${a.weekReactions} · 💬 чатов ${a.weekChats.size}</p>`
    inner += `<p>${state}</p>`
  }
  if (a.qr) inner += `<img src="${a.qr}" alt="QR">`
  if (a.pairCode) inner += `<p>Код для связи:</p><p class="code">${a.pairCode}</p>`
  inner += `<form method="post" action="/account/${a.id}/pair">
    <input name="phone" placeholder="Номер, напр. 79001234567">
    <button>Получить код вместо QR</button>
  </form>`
  inner += `<form method="post" action="/account/${a.id}/reset"><button class="red">🔑 Новый QR (сброс сессии)</button></form>`
  inner += `<div class="log">${a.events.map(e => `<div>${e}</div>`).join('') || '<div>событий пока нет</div>'}</div>`
  return `<div class="card">${inner}</div>`
}

app.get('/', (req, res) => {
  const cards = Object.values(accounts).map(card).join('')
  res.send(`<!DOCTYPE html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="30"><title>WA Панель</title>
<style>
body{font-family:sans-serif;background:#111;color:#eee;margin:0;padding:16px}
.pair{background:#232838;border-radius:12px;padding:14px;margin-bottom:14px}
.pair-row{display:flex;gap:12px;align-items:center;margin:4px 0;padding:4px 0;border-bottom:1px solid #333}
.seed{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:6px 0}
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
<div class="pair"><b>⚙️ Прогрев: ${enginePaused ? '<span class="wait">⏸ НА ПАУЗЕ</span>' : '<span class="ok">▶ РАБОТАЕТ</span>'}</b>
  <form method="post" action="/engine/pause" style="display:inline"><button class="red" style="width:auto;padding:8px 16px">⏹ Стоп прогрев</button></form>
  <form method="post" action="/engine/resume" style="display:inline"><button style="width:auto;padding:8px 16px">▶ Старт прогрева</button></form>
</div>
<div class="pair"><b>📊 Недельная статистика</b><p>${weeklyTotalsHTML()}</p></div>
<div class="pair"><b>🔄 Активные пары</b>${activePairsHTML()}</div>
<div class="pair"><b>📋 Очередь свободных</b>${queueHTML()}</div>
${seedControls()}
<div class="pair">
  <form method="post" action="/pair/force" style="display:inline"><button style="width:auto;padding:8px 16px">▶ Спаррить сейчас</button></form>
  <form method="post" action="/pair/stopall" style="display:inline"><button class="red" style="width:auto;padding:8px 16px">⏹ Остановить все</button></form>
  <form method="post" action="/pair/shuffle" style="display:inline"><button style="width:auto;padding:8px 16px;background:#8e44ad">🔀 Перемешать пары</button></form>
</div>
<div class="grid">${cards}</div>
<p style="color:#888">Обновление каждые 30 сек · Управление: Telegram /menu</p>
</body></html>`)
})

app.post('/account/:id/pair', async (req, res) => {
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

app.post('/account/:id/reset', (req, res) => {
  const id = +req.params.id
  const a = accounts[id]
  if (a.pairId) stopPair(a.pairId, 'сброс вручную')
  try { a.sock?.end(undefined) } catch (e) {}
  wipeSession(id)
  a.number = null
  a.qr = null
  a.qrBuffer = null
  a.wasConnected = false
  logEvent(a, '🔑 сброс сессии — генерирую новый QR')
  setTimeout(() => startAccount(id), 2000)
  res.redirect('/')
})

app.post('/seed/:p', (req, res) => {
  seed.partner = +req.params.p
  seed.until = Date.now() + SEED_WINDOW_SEC * 1000
  res.redirect('/')
})

app.post('/pair/force', async (req, res) => {
  for (const id of ACCOUNT_IDS) accounts[id].cooldownUntil = 0
  await tryAutoPair()
  res.redirect('/')
})

app.post('/pair/stopall', (req, res) => {
  for (const id of [...pairs.keys()]) stopPair(id, 'вручную')
  res.redirect('/')
})

// если адрес открыли GET-ом (обновление страницы) — просто домой
app.get(['/pair/shuffle', '/pair/force', '/pair/stopall', '/engine/pause', '/engine/resume'], (req, res) => {
  res.redirect('/')
})

app.post('/pair/shuffle', async (req, res) => {
  await shufflePairs()
  res.redirect('/')
})

app.post('/engine/pause', (req, res) => {
  enginePaused = true
  for (const id of [...pairs.keys()]) stopPair(id, 'пауза')
  logEvent(accounts[HUB_ID], '⏸ прогрев на паузе')
  res.redirect('/')
})

app.post('/engine/resume', (req, res) => {
  enginePaused = false
  for (const id of ACCOUNT_IDS) accounts[id].cooldownUntil = 0
  logEvent(accounts[HUB_ID], '▶ прогрев возобновлён')
  tryAutoPair()
  res.redirect('/')
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log('Панель запущена на порту ' + PORT)
  tgSend('🚀 Сервер запущен. Управление: /menu')
})

for (const id of ACCOUNT_IDS) {
  startAccount(id).catch(e => console.log(`Ошибка запуска acc${id}:`, e.message))
}

setInterval(() => tryAutoPair(), 30000)
setInterval(() => maybeReact(), 30000)
setInterval(() => tgPoll(), 3000)
setTimeout(() => statsLoad(), 15000)
setInterval(() => statsSave(), 5 * 60000)

let lastDay = new Date().toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
setInterval(() => {
  const today = new Date().toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
  if (today !== lastDay) {
    lastDay = today
    for (const id of ACCOUNT_IDS) {
      accounts[id].daySent = 0
      accounts[id].dayReceived = 0
    }
    statsSave()
    tgSend('📅 Новый день — дневные счётчики обнулены')
  }
}, 60000)

setInterval(async () => {
  if (Date.now() - lastTgReport < 24 * 3600 * 1000) return
  lastTgReport = Date.now()
  const lines = ['📊 Ежедневный отчёт:']
  for (const id of ACCOUNT_IDS) {
    const a = accounts[id]
    if (a.number) {
      lines.push(`Акк ${id}: ↗${a.daySent} ↙${a.dayReceived} сегодня · 📨${a.weekMessages} ⭐${a.weekReactions} за неделю`)
    }
  }
  lines.push(`Активных пар: ${pairs.size}`)
  await tgSend(lines.join('\n'))
}, 3600000)

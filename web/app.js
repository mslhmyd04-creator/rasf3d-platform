import { createClient } from '@supabase/supabase-js';

const api = createClient(
  'https://bjyuyvgwzmsyvsjlhhrf.supabase.co',
  'sb_publishable_Ubepg1EBXw7jp2ThrwnN1w_0EXQHSrw',
  { auth: { flowType: 'pkce' } }
);

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const money = value => value == null ? '—' : '$' + Number(value).toFixed(2);
const amount = value => '<bdi>' + money(value) + '</bdi>';
const fmtDate = new Intl.DateTimeFormat('ar', { timeZone:'Asia/Aden', dateStyle:'medium', timeStyle:'short' });
const today = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Aden', year:'numeric', month:'2-digit', day:'2-digit' });
const dateAt = (days = 0) => today.format(new Date(Date.now() + days * 86400000));
const statuses = {
  draft:'مسودة بانتظار الإرسال', review:'قيد المراجعة', offered:'عرض سعر جاهز', queued:'مجدول للتنفيذ',
  printing:'قيد الطباعة', ready:'جاهز', shipped:'في الطريق', completed:'تم التسليم', cancelled:'ملغى'
};
const palette = [
  ['أبيض','#f8f7f4'], ['أسود','#212236'], ['بنفسجي','#714cf1'], ['أخضر نعناعي','#27caa4'],
  ['أزرق','#416fe5'], ['أحمر','#c13951'], ['أصفر','#efc448'], ['برتقالي','#ed7730']
];
const fileAccept = '.stl,.3mf,.obj,.step,.stp,.pdf,.png,.jpg,.jpeg,.webp';
const quoteForm = $('#quote-form');
const cartForm = $('#cart-form');
const colors = new Set([palette[0][1]]);
const cart = new Map();
let settings;
let session;
let staff = false;
let products = [];
let adminRows = [];
let currentOrder;
let adminOrder;
let editProduct;
let draft;
let shopRequest;
let authMode = 'login';
let smsNumber = '';
let pageVersion = 0;
let detailVersion = 0;

const allowedRoutes = new Set(['home','quote','store','orders','admin']);
function route() {
  const hash = location.hash.slice(1);
  return allowedRoutes.has(hash) ? hash : 'home';
}
function goto(page) {
  if (route() === page) void renderPage();
  else location.hash = page;
}
function notice(node, message) {
  node.hidden = !message;
  node.textContent = message || '';
}
function data(result) {
  if (result.error) throw result.error;
  return result.data;
}
function explain(error) {
  const labels = {
    AUTH_REQUIRED:'سجّل الدخول للمتابعة.', FILES_REQUIRED:'ارفع ملف عمل أولًا.',
    INVALID_ORDER:'راجع الاسم ورقم التواصل وموعد التسليم.',
    INVALID_SPECS:'راجع مواصفات الطباعة والوزن والمدة.',
    INVALID_TRANSITION:'تغيرت حالة الطلب. حدّث الصفحة وحاول مرة أخرى.',
    OUT_OF_STOCK:'الكمية المطلوبة غير متوفرة حاليًا.',
    weak_password:'استخدم كلمة مرور أقوى.',
    invalid_credentials:'تحقق من البريد الإلكتروني وكلمة المرور.',
    email_not_confirmed:'افتح رابط تأكيد البريد أولًا.',
    email_address_not_authorized:'إرسال بريد التأكيد لم يُفعّل للعملاء بعد.',
    otp_expired:'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.',
    sms_send_failed:'تعذّر إرسال الرمز. تحقق من الرقم أو حاول لاحقًا.',
    provider_disabled:'طريقة الدخول هذه بانتظار تفعيلها.',
    over_email_send_rate_limit:'انتظر قبل الطلب مرة أخرى.',
    over_sms_send_rate_limit:'انتظر قبل طلب رمز آخر.'
  };
  return labels[error?.code] || labels[error?.message] || error?.userMessage ||
    'تعذّر إكمال العملية. تحقّق من الاتصال وحاول مجددًا.';
}
const invalid = userMessage => Object.assign(new Error(userMessage), { userMessage });
async function submit(event, target, task) {
  event.preventDefault();
  const button = event.submitter || event.currentTarget.querySelector('[type="submit"]');
  if (button?.disabled) return;
  if (button) button.disabled = true;
  notice(target, '');
  try { await task(); }
  catch (error) { notice(target, explain(error)); }
  finally { if (button) button.disabled = false; }
}
function needAccount() {
  if (session) return true;
  openAccount();
  return false;
}
const asObject = form => Object.fromEntries(new FormData(form));
function connectionFields(input) {
  return {
    customer:input.customer, phone:input.phone, delivery:input.delivery, requested_on:input.date,
    address:input.delivery === 'courier' ? input.address : ''
  };
}
function initForm(form, days) {
  form.elements.date.min = dateAt();
  form.elements.date.max = dateAt(365);
  form.elements.date.defaultValue = dateAt(days);
  const address = form.elements.address;
  function delivery() {
    address.required = form.elements.delivery.value === 'courier';
    address.closest('label').hidden = !address.required;
  }
  form.elements.delivery.addEventListener('change', delivery);
  delivery();
  const locationButton = document.createElement('button');
  locationButton.type = 'button';
  locationButton.className = 'text-button';
  locationButton.textContent = 'إضافة موقعي الحالي';
  address.after(locationButton);
  locationButton.addEventListener('click', () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(fix => {
      const query = fix.coords.latitude.toFixed(6) + ',' + fix.coords.longitude.toFixed(6);
      address.value = (address.value.trim() + ' https://www.google.com/maps?q=' + query).trim().slice(0,300);
    }, () => notice(form.querySelector('[role="status"]'), 'تعذّر تحديد الموقع. يمكنك لصق رابط الخريطة.'));
  });
}
function renderColors() {
  $('#colors').innerHTML = palette.map(([name, hex]) =>
    '<button type="button" class="swatch" data-color="' + hex + '" style="--swatch:' + hex +
    '" aria-pressed="' + colors.has(hex) + '"><i aria-hidden="true"></i>' + name + '</button>'
  ).join('');
  $('#color-hint').textContent = colors.size + ' من 4 ألوان محددة';
}
function printSpecs(values) {
  return {
    material:values.material, grams:values.grams === '' ? null : Number(values.grams),
    hours:values.hours === '' ? null : Number(values.hours), quantity:Number(values.quantity),
    design:Number(values.design), layer:values.layer, colors:[...colors], notes:values.notes
  };
}
function renderQuote() {
  const values = asObject(quoteForm);
  const result = settings && window.RasfPricing.quote({
    ...printSpecs(values), margin:Number(settings.margin), delivery:values.delivery
  }, {
    materials:{ PLA:Number(settings.pla), PETG:Number(settings.petg), ASA:Number(settings.asa) },
    rates:{ printHour:Number(settings.machine_hour), preparation:Number(settings.handling),
      overhead:0, designHour:Number(settings.design_hour), courier:Number(settings.courier) }
  });
  $('#quote-total').textContent = money(result?.total);
  $('#quote-breakdown').innerHTML = result ?
    '<div><dt>الطباعة والتجهيز</dt><dd>' + amount(result.postMargin) + '</dd></div>' +
    '<div><dt>التوصيل</dt><dd>' + amount(result.shipping) + '</dd></div>' :
    '<div><dt>' + (settings ? 'أدخل الوزن والمدة لعرض التقدير.' : 'جارٍ تحميل أسعار الورشة.') + '</dt></div>';
}
function fileList(input, limit = 5) {
  const files = [...input.files];
  if (files.length > limit) throw invalid('اختر حتى ' + limit + ' ملفات.');
  for (const f of files) {
    if (!f.size || f.size > 20 * 1024 * 1024 || !/\.(stl|3mf|obj|step|stp|pdf|png|jpe?g|webp)$/i.test(f.name)) {
      throw invalid('تحقق من صيغة الملف وحجمه، الحد 20 ميغابايت لكل ملف.');
    }
  }
  return files;
}
const bucket = api.storage.from('order-files');
const fileTitle = name => {
  const text = name.split('_')[1];
  if (!text) return name;
  try { return new TextDecoder().decode(Uint8Array.from(text.match(/../g), pair => parseInt(pair,16))); }
  catch { return name; }
};
function uploadName(file) {
  const ext = file.name.split('.').at(-1).toLowerCase();
  const bytes = new TextEncoder().encode(file.name).slice(0,60);
  const readable = Array.from(bytes,byte => byte.toString(16).padStart(2,'0')).join('');
  return crypto.randomUUID() + '_' + readable + '_' + ext + '.' + ext;
}
async function uploadFiles(id, files, sent = new Map()) {
  for (const file of files) {
    if (sent.has(file)) continue;
    const name = uploadName(file);
    data(await bucket.upload(id + '/' + name, file, { contentType:'application/octet-stream', upsert:false }));
    sent.set(file,name);
  }
  return [...sent.values()].map(fileTitle);
}
async function changeOrder(id, action, options = {}) {
  data(await api.rpc('change_order', { p_id:id,p_action:action,...options }));
}

initForm(quoteForm,3);
initForm(cartForm,2);
$('#material').innerHTML = '<option>PLA</option><option>PETG</option><option>ASA</option>';
renderColors();
$('#colors').addEventListener('click', event => {
  const item = event.target.closest('[data-color]');
  if (!item) return;
  const color = item.dataset.color;
  if (colors.has(color)) colors.delete(color);
  else if (colors.size < 4) colors.add(color);
  renderColors();
  $('#colors [data-color="' + color + '"]').focus();
});
quoteForm.addEventListener('input',renderQuote);
quoteForm.elements.files.addEventListener('change', () => {
  try { $('#picked-files').textContent = fileList(quoteForm.elements.files).map(file => file.name).join(' · ') || 'اختر ملف العمل.'; }
  catch (error) { $('#picked-files').textContent = explain(error); }
});
quoteForm.addEventListener('submit', event => void submit(event,$('#quote-message'),async () => {
  if (!needAccount()) return;
  const files = fileList(quoteForm.elements.files);
  if (!files.length || !colors.size) throw invalid('اختر ملف العمل ولونًا واحدًا على الأقل.');
  const values = asObject(quoteForm);
  const specs = printSpecs(values);
  if ((specs.grams == null) !== (specs.hours == null)) {
    throw invalid('أدخل الوزن والمدة معًا أو اتركهما فارغين للمراجعة.');
  }
  const payload = { ...connectionFields(values), kind:'print', title:values.title, specs };
  if (!draft) draft = { id:crypto.randomUUID(), sent:new Map() };
  data(await api.rpc('create_order',{ p_id:draft.id,p_data:payload }));
  currentOrder = draft.id;
  try {
    await uploadFiles(draft.id,files,draft.sent);
    await changeOrder(draft.id,'submit');
  } catch (error) {
    throw invalid(explain(error) + ' حُفظت المسودة في طلباتي ويمكن استكمالها.');
  }
  draft = undefined;
  quoteForm.reset();
  quoteForm.elements.delivery.dispatchEvent(new Event('change'));
  $('#picked-files').textContent = 'حتى 5 ملفات، بحد أقصى 20 ميغابايت لكل ملف.';
  renderQuote();
  goto('orders');
}));

function imageUrl(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; }
  catch { return ''; }
}
function renderStore() {
  $('#products').innerHTML = products.map(product => {
    const img = imageUrl(product.photo_url);
    return '<article class="product card">' + (img ? '<img class="product-photo" alt="" src="' + h(img) + '" loading="lazy">' : '') +
      '<h2>' + h(product.name) + '</h2><p>' + h(product.description) + '</p>' +
      '<div class="product-bottom"><strong>' + amount(product.price) + '</strong>' +
      '<button class="button outline" data-add="' + product.id + '"' +
      (product.stock > (cart.get(product.id) || 0) ? '' : ' disabled') + '>' +
      (product.stock ? 'أضف للسلة' : 'نفد المخزون') + '</button></div></article>';
  }).join('') || '<p class="card muted">تظهر المنتجات هنا بعد إضافتها إلى المتجر.</p>';
  renderCart();
}
function renderCart() {
  let total = 0;
  $('#cart').innerHTML = products.filter(item => cart.has(item.id)).map(item => {
    const qty = cart.get(item.id);
    total += Number(item.price) * qty;
    return '<div class="cart-line"><span>' + h(item.name) + ' × ' + qty + '</span>' +
      '<button type="button" class="text-button" data-remove="' + item.id + '">إنقاص</button></div>';
  }).join('') || '<p class="muted">السلة فارغة.</p>';
  if (cart.size && cartForm.elements.delivery.value === 'courier') total += Number(settings?.courier || 0);
  $('#cart-total').textContent = money(total);
}
$('#products').addEventListener('click', event => {
  const id = event.target.closest('[data-add]')?.dataset.add;
  if (!id) return;
  const qty = (cart.get(id) || 0) + 1;
  if (qty <= products.find(item => item.id === id).stock && qty <= 1000) cart.set(id,qty);
  renderStore();
});
$('#cart').addEventListener('click', event => {
  const id = event.target.closest('[data-remove]')?.dataset.remove;
  if (!id) return;
  const qty = cart.get(id) - 1;
  if (qty) cart.set(id,qty);
  else cart.delete(id);
  renderStore();
});
cartForm.elements.delivery.addEventListener('change',renderCart);
cartForm.addEventListener('submit', event => void submit(event,$('#cart-message'),async () => {
  if (!needAccount()) return;
  if (!cart.size) throw invalid('أضف منتجًا للسلة للمتابعة.');
  const payload = { ...connectionFields(asObject(cartForm)), kind:'store', cart:Object.fromEntries(cart) };
  const fingerprint = JSON.stringify(payload);
  if (shopRequest?.fingerprint !== fingerprint) shopRequest = { id:crypto.randomUUID(),fingerprint };
  currentOrder = data(await api.rpc('create_order',{ p_id:shopRequest.id, p_data:payload }));
  shopRequest = undefined;
  cart.clear();
  goto('orders');
}));

const code = order => 'R3-' + order.number;
const selectOrder = order => '<button class="order-row" type="button" data-order="' + order.id + '">' +
  '<span><strong>' + h(order.title) + '</strong><small>' + code(order) + ' · ' + h(order.promised_on || order.requested_on) +
  '</small></span><span class="pill">' + statuses[order.status] + '</span></button>';

function linkedAddress(text) {
  const raw = String(text || '');
  const match = raw.match(/https:\/\/[^\s]+/);
  if (!match) return h(raw);
  const safe = imageUrl(match[0]);
  return h(raw.replace(match[0],'').trim()) + (safe ?
    ' <a class="text-button" href="' + h(safe) + '" target="_blank" rel="noopener noreferrer">فتح موقع التسليم</a>' : '');
}
const transitions = {
  review:['offer','cancelled'], offered:['offer','cancelled'], queued:['printing','ready','cancelled'],
  printing:['ready'], ready:['shipped','completed'], shipped:['completed']
};
function adminActions(order) {
  const actions = (transitions[order.status] || []).filter(action =>
    !(action === 'shipped' && order.delivery !== 'courier') &&
    !(action === 'printing' && order.kind !== 'print') &&
    !(action === 'cancelled' && Number(order.paid))
  );
  if (order.kind === 'store' && order.status === 'review') actions.unshift('queued');
  if (order.final_price != null && order.status !== 'cancelled') actions.push('payment');
  const actionLabel = { offer:'إرسال عرض السعر', payment:'تسجيل المبلغ المحصّل', ...statuses };
  if (!actions.length) return '';
  return '<form class="stack admin-actions" data-task="admin-action"><h3>إدارة التنفيذ والتحصيل</h3>' +
    '<label>الإجراء<select name="action">' + actions.map(action =>
      '<option value="' + action + '">' + actionLabel[action] + '</option>').join('') + '</select></label>' +
    '<label data-show="offer">السعر النهائي بالدولار <input name="price" type="number" min="0" max="99999999" step=".01" value="' +
      h(order.final_price ?? order.estimated ?? '') + '"></label>' +
    '<label data-show="offer">موعد التسليم المعتمد <input name="due" type="date" min="' +
      dateAt() + '" value="' + h(order.promised_on || order.requested_on) + '"></label>' +
    '<label data-show="payment">إجمالي المبلغ المحصّل <input name="paid" type="number" min="0" max="' +
      h(order.final_price ?? 0) + '" step=".01" value="' + h(order.paid) + '"></label>' +
    '<button class="button solid" type="submit">حفظ التحديث</button></form>';
}
function point(label, html) {
  return '<div class="order-data"><dt>' + label + '</dt><dd>' + html + '</dd></div>';
}
async function orderDetails(panel,id,manage) {
  const version = ++detailVersion;
  panel.innerHTML = '<p class="muted">جارٍ تحميل تفاصيل الطلب.</p>';
  try {
    const [order, messages, files, events, lines] = (await Promise.all([
      api.from('orders').select('*').eq('id',id).single(),
      api.from('messages').select('*').eq('order_id',id).order('created_at',{ascending:false}).limit(100),
      bucket.list(id,{ limit:100, sortBy:{column:'created_at',order:'asc'} }),
      api.from('order_events').select('*').eq('order_id',id).order('id'),
      api.from('order_items').select('*').eq('order_id',id)
    ])).map(data);
    if (version !== detailVersion) return;
    const spec = order.specs;
    const knownColors = spec.colors?.map(hex => palette.find(color => color[1] === hex)?.[0] || hex).join('، ');
    const more = order.kind === 'print' ?
      point('الخامة والألوان',h(spec.material + ' · ' + knownColors)) +
      point('الكمية والطبقة',h(spec.quantity + ' قطعة · ' + spec.layer + ' مم')) +
      point('الوزن والمدة للقطعة',spec.grams == null ? 'بانتظار المراجعة' : h(spec.grams + ' غ · ' + spec.hours + ' ساعة')) +
      (spec.notes ? point('ملاحظات العمل',h(spec.notes)) : '') :
      point('المنتجات',lines.map(item => h(item.name) + ' × ' + item.quantity + ' · ' + amount(item.unit_price)).join('<br>'));
    panel.innerHTML = '<header class="section-head"><div><small>' + code(order) + '</small><h2>' + h(order.title) +
      '</h2></div><span class="pill">' + statuses[order.status] + '</span></header><dl class="order-meta">' +
      point('العميل',h(order.customer) + ' · <bdi>' + h(order.phone) + '</bdi>') +
      point('موعد التسليم',h(order.promised_on || order.requested_on) + (order.promised_on ? ' · معتمد' : ' · مطلوب')) +
      point('طريقة التسليم',order.delivery === 'pickup' ? 'استلام من الورشة' +
        (settings?.workshop ? ' · ' + linkedAddress(settings.workshop) : '') : linkedAddress(order.address)) +
      more + point('التقدير الأولي',amount(order.estimated)) + point('السعر النهائي',amount(order.final_price)) +
      point('المحصّل',amount(order.paid)) + (order.final_price == null ? '' :
        point('الرصيد المتبقي',amount(Number(order.final_price)-Number(order.paid)))) + '</dl>' +
      (manage ? adminActions(order) : '') +
      (!manage && order.status === 'offered' ? '<button class="button solid" data-accept>اعتماد السعر والموعد</button>' : '') +
      '<section class="stack thread"><h3>ملفات الطلب</h3><div class="files-list">' +
      (files.map((file,index) => !file.id ? '' :
        '<button type="button" class="text-button" data-file="' + index + '">' + h(fileTitle(file.name)) + '</button>').join('') ||
        '<span class="muted">لا توجد ملفات.</span>') + '</div>' +
      (order.status === 'draft' ? '<form class="stack" data-task="resume"><label>ملفات مسودة الطباعة<input name="file" type="file" multiple accept="' +
        fileAccept + '"></label><button class="button solid" type="submit">إكمال الإرسال</button></form>' : '') +
      '</section><section class="thread"><h3>سجل التنفيذ</h3>' +
      '<ul class="event-list">' + events.map(event => '<li>' + statuses[event.status] + ' <small>' +
        fmtDate.format(new Date(event.created_at)) + '</small></li>').join('') + '</ul></section>' +
      '<section class="thread"><div class="section-head"><h3>المحادثة</h3><button type="button" class="text-button" data-refresh>تحديث</button></div>' +
      (messages.length ? messages.reverse().map(message => '<div class="message"><small>' +
        (message.staff ? 'فريق رصف' : 'العميل') + ' · ' + fmtDate.format(new Date(message.created_at)) +
        '</small><p>' + h(message.body) + '</p></div>').join('') : '<p class="muted">ابدأ المحادثة بإرسال رسالة.</p>') +
      (!['draft','cancelled'].includes(order.status) ?
        '<form class="stack" data-task="chat"><label>رسالة<textarea name="message" rows="2" maxlength="2600"></textarea></label>' +
        '<label>إرفاق صورة أو ملف <input name="file" type="file" accept="' + fileAccept + '"></label>' +
        '<button class="button solid" type="submit">إرسال</button></form>' : '') + '</section>' +
      '<p class="notice" role="status" hidden></p>';
    const message = panel.querySelector('[role="status"]');
    const refresh = () => void renderPage();
    panel.querySelector('[data-refresh]').addEventListener('click',refresh);
    panel.querySelector('[data-accept]')?.addEventListener('click',async event => {
      event.currentTarget.disabled = true;
      try { await changeOrder(id,'accept'); refresh(); }
      catch (error) { notice(message,explain(error)); event.target.disabled = false; }
    });
    panel.querySelectorAll('[data-file]').forEach(button => button.addEventListener('click',async () => {
      button.disabled = true;
      try {
        const name = files[Number(button.dataset.file)].name;
        const blob = data(await bucket.download(id + '/' + name));
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fileTitle(name).replace(/[/\\]/g,'_');
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),30000);
      } catch (error) { notice(message,explain(error)); }
      finally { button.disabled = false; }
    }));
    const resume = panel.querySelector('[data-task="resume"]');
    const uploaded = new Map();
    resume?.addEventListener('submit',event => void submit(event,message,async () => {
      await uploadFiles(id,fileList(resume.elements.file),uploaded);
      await changeOrder(id,'submit');
      if (draft?.id === id) draft = undefined;
      refresh();
    }));
    const chat = panel.querySelector('[data-task="chat"]');
    const chatUploaded = new Map();
    chat?.addEventListener('submit',event => void submit(event,message,async () => {
      const body = chat.elements.message.value.trim();
      const attachments = fileList(chat.elements.file,1);
      if (!body && !attachments.length) throw invalid('اكتب رسالة أو اختر ملفًا.');
      const names = attachments.length ? await uploadFiles(id,attachments,chatUploaded) : [];
      data(await api.from('messages').insert({
        order_id:id, body:[body,names.length ? 'مرفق في ملفات الطلب: ' + names.at(-1) : ''].filter(Boolean).join('\n')
      }));
      refresh();
    }));
    const form = panel.querySelector('[data-task="admin-action"]');
    if (form) {
      const sync = () => form.querySelectorAll('[data-show]').forEach(label => {
        label.hidden = label.dataset.show !== form.elements.action.value;
        label.querySelector('input').required = !label.hidden;
      });
      form.elements.action.addEventListener('change',sync);
      sync();
      form.addEventListener('submit',event => void submit(event,message,async () => {
        const input = asObject(form);
        await changeOrder(id,input.action,{
          p_price:input.action === 'offer' ? Number(input.price) : null,
          p_due:input.action === 'offer' ? input.due : null,
          p_paid:input.action === 'payment' ? Number(input.paid) : null
        });
        refresh();
      }));
    }
  } catch (error) {
    if (version === detailVersion) panel.textContent = explain(error);
  }
}
async function loadOrders(version) {
  const list = $('#orders-list');
  const panel = $('#order-detail');
  if (!session) {
    list.innerHTML = '<h2>طلباتي</h2><p class="muted">سجّل الدخول لعرض طلباتك ومراسلة الفريق.</p>' +
      '<button type="button" class="button solid" data-login>تسجيل الدخول</button>';
    panel.innerHTML = '';
    list.querySelector('[data-login]').addEventListener('click',() => openAccount());
    return;
  }
  list.textContent = 'جارٍ تحميل طلباتك.';
  panel.innerHTML = '';
  try {
    const orders = data(await api.from('orders').select('id,number,title,status,requested_on,promised_on')
      .eq('customer_id',session.user.id).order('number',{ascending:false}).limit(100));
    if (version !== pageVersion) return;
    list.innerHTML = '<h2>طلباتي</h2>' + (orders.map(selectOrder).join('') || '<p class="muted">لا توجد طلبات بعد.</p>');
    if (!orders.some(item => item.id === currentOrder)) currentOrder = orders[0]?.id;
    if (currentOrder) void orderDetails(panel,currentOrder,false);
  } catch (error) {
    if (version === pageVersion) list.textContent = explain(error);
  }
}
$('#orders-list').addEventListener('click', event => {
  const id = event.target.closest('[data-order]')?.dataset.order;
  if (id) { currentOrder = id; void orderDetails($('#order-detail'),id,false); }
});

function renderAdminRows() {
  const search = $('#admin-search').value.trim().toLowerCase();
  const status = $('#admin-status').value;
  const orders = adminRows.filter(order => (!status || order.status === status) &&
    (!search || (code(order) + ' ' + order.title + ' ' + order.customer + ' ' + order.phone).toLowerCase().includes(search)));
  $('#admin-orders').innerHTML = orders.map(order => '<tr><td>' + code(order) + '<br>' + h(order.title) +
    '</td><td>' + h(order.customer) + '</td><td>' + h(order.promised_on || order.requested_on) +
    '</td><td>' + statuses[order.status] + '</td><td>' + amount(order.final_price ?? order.estimated) +
    '</td><td>' + amount(order.paid) + '</td><td><button class="text-button" data-admin-order="' + order.id +
    '">عرض</button></td></tr>').join('') || '<tr><td colspan="7">لا توجد نتائج.</td></tr>';
}
function renderCatalog(items) {
  const product = items.find(item => item.id === editProduct);
  const value = key => h(product?.[key] ?? '');
  $('#catalog-admin').innerHTML = '<div class="catalog-list">' + items.map(item => '<button type="button" class="order-row" data-product="' +
    item.id + '"><span><strong>' + h(item.name) + '</strong><small>' + (item.active ? 'منشور' : 'مخفي') + ' · ' +
    item.stock + ' بالمخزون</small></span><span>' + amount(item.price) + '</span></button>').join('') + '</div>' +
    '<form class="stack"><h3>' + (product ? 'تعديل المنتج' : 'منتج جديد') + '</h3>' +
    '<label>الاسم <input name="name" maxlength="100" required value="' + value('name') + '"></label>' +
    '<label>الوصف <textarea name="description" maxlength="600" rows="2">' + value('description') + '</textarea></label>' +
    '<label>رابط الصورة <input name="photo_url" type="url" maxlength="498" placeholder="https://" value="' + value('photo_url') + '"></label>' +
    '<div class="field-grid"><label>السعر بالدولار <input name="price" type="number" min="0" max="99999999" step=".01" required value="' +
    value('price') + '"></label><label>المخزون <input name="stock" type="number" min="0" max="1000000" step="1" required value="' +
    value('stock') + '"></label></div><label class="check"><input name="active" type="checkbox"' +
    (product?.active ? ' checked' : '') + '> إظهار في المتجر</label><div class="actions">' +
    '<button class="button solid" type="submit">حفظ المنتج</button>' +
    (product ? '<button type="button" class="button outline" data-new>منتج جديد</button>' : '') +
    '</div><p class="notice" role="status" hidden></p></form>';
  const target = $('#catalog-admin');
  target.querySelectorAll('[data-product],[data-new]').forEach(button => button.addEventListener('click',() => {
    editProduct = button.dataset.product;
    renderCatalog(items);
  }));
  const form = target.querySelector('form');
  form.addEventListener('submit',event => void submit(event,form.querySelector('[role="status"]'),async () => {
    const fields = asObject(form);
    const input = { name:fields.name.trim(), description:fields.description, photo_url:fields.photo_url.trim(),
      price:Number(fields.price), stock:Number(fields.stock), active:form.elements.active.checked };
    if (input.photo_url && !imageUrl(input.photo_url)) throw invalid('استخدم رابط صورة يبدأ بـ HTTPS.');
    if (product) data(await api.from('products').update(input).eq('id',product.id));
    else data(await api.from('products').insert(input));
    editProduct = undefined;
    void renderPage();
  }));
}
function renderSettings() {
  if (!settings) return;
  const labels = {pla:'PLA / كغ',petg:'PETG / كغ',asa:'ASA / كغ',machine_hour:'تشغيل الطابعة / ساعة',
    handling:'تجهيز ومصاريف / قطعة',design_hour:'تصميم / ساعة',courier:'رسوم التوصيل'};
  const target = $('#settings-admin');
  target.innerHTML = '<form class="stack"><div class="field-grid"><label>هامش الربح من سعر البيع<select name="margin">' +
    [20,30,50].map(n => '<option value="' + n / 100 + '"' + (Number(settings.margin) === n / 100 ? ' selected' : '') + '>' +
      n + '%</option>').join('') + '</select></label>' +
    Object.entries(labels).map(([key,label]) => '<label>' + label + '<input name="' + key +
      '" type="number" min="0" max="999999" step=".01" required value="' + h(settings[key]) + '"></label>').join('') +
    '<label>رقم التواصل العام <input name="contact" type="tel" maxlength="100" value="' + h(settings.contact) + '"></label>' +
    '<label>عنوان الورشة أو رابطها <input name="workshop" maxlength="300" value="' + h(settings.workshop) + '"></label></div>' +
    '<button class="button solid" type="submit">حفظ الإعدادات</button><p class="notice" role="status" hidden></p></form>';
  const form = target.querySelector('form');
  form.addEventListener('submit',event => void submit(event,form.querySelector('[role="status"]'),async () => {
    const values = asObject(form);
    for (const key of [...Object.keys(labels),'margin']) values[key] = Number(values[key]);
    data(await api.from('shop_settings').update(values).eq('singleton',true));
    await loadSettings();
    notice(form.querySelector('[role="status"]'),'حُفظت إعدادات المتجر.');
  }));
}
async function loadAdmin(version) {
  const message = $('#admin-error');
  $('#admin-content').hidden = true;
  if (!staff) {
    notice(message,session ? 'هذه الصفحة مخصصة لفريق إدارة رصف.' : 'سجّل الدخول بحساب الإدارة.');
    return;
  }
  notice(message,'جارٍ تحميل لوحة الإدارة.');
  try {
    const [orders,catalog] = (await Promise.all([
      api.from('orders').select('*').neq('status','draft').order('requested_on').order('number').limit(500),
      api.from('products').select('*').order('created_at',{ascending:false}).limit(300)
    ])).map(data);
    if (version !== pageVersion) return;
    notice(message,'');
    $('#admin-content').hidden = false;
    adminRows = orders.sort((a,b) =>
      (a.promised_on || a.requested_on).localeCompare(b.promised_on || b.requested_on) || a.number-b.number);
    renderAdminRows();
    const customers = new Map();
    let paid = 0;
    let remaining = 0;
    for (const order of orders) {
      const info = customers.get(order.customer_id) || { name:order.customer,phone:order.phone,count:0,paid:0 };
      info.count += 1;
      info.paid += Number(order.paid);
      paid += Number(order.paid);
      if (order.status !== 'cancelled') remaining += Number(order.final_price ?? 0) - Number(order.paid);
      customers.set(order.customer_id,info);
    }
    $('#stats').innerHTML = [['الطلبات المحمّلة',orders.length],['قيد التنفيذ',orders.filter(order =>
      ['queued','printing','ready','shipped'].includes(order.status)).length],['المبالغ المحصّلة',amount(paid)],
      ['أرصدة الطلبات',amount(remaining)]].map(([label,value]) =>
        '<div class="card"><small>' + label + '</small><strong>' + value + '</strong></div>').join('');
    $('#admin-customers').innerHTML = [...customers.values()].map(info => '<tr><td>' + h(info.name) +
      '</td><td><bdi>' + h(info.phone) + '</bdi></td><td>' + info.count + '</td><td>' +
      amount(info.paid) + '</td></tr>').join('') || '<tr><td colspan="4">لا يوجد عملاء بعد.</td></tr>';
    renderCatalog(catalog);
    renderSettings();
    if (adminOrder) void orderDetails($('#admin-detail'),adminOrder,true);
  } catch (error) {
    if (version === pageVersion) notice(message,explain(error));
  }
}
$('#admin-status').innerHTML += Object.entries(statuses).filter(([key]) => key !== 'draft')
  .map(([key,value]) => '<option value="' + key + '">' + value + '</option>').join('');
$('#admin-search').addEventListener('input',renderAdminRows);
$('#admin-status').addEventListener('change',renderAdminRows);
$('#admin-orders').addEventListener('click',event => {
  const id = event.target.closest('[data-admin-order]')?.dataset.adminOrder;
  if (id) { adminOrder = id; void orderDetails($('#admin-detail'),id,true); }
});

const dialog = $('#account');
const titles = {
  login:'تسجيل الدخول', signup:'إنشاء حساب', phone:'الدخول برقم الهاتف', verify:'تأكيد رقم الهاتف',
  reset:'استعادة كلمة المرور', password:'تعيين كلمة مرور جديدة'
};
const authReturn = () => new URL(location.pathname,location.origin).href;
function openAccount(mode = 'login') {
  showAuth(mode);
  if (!dialog.open) dialog.showModal();
}
function showAuth(mode) {
  authMode = mode;
  const signed = Boolean(session) && mode !== 'password';
  $('#account-title').textContent = signed ? 'حسابي' : titles[mode];
  $('.auth-tabs').hidden = signed || mode === 'password';
  $('#google-login').hidden = signed || mode === 'password';
  $('#sign-out').hidden = !signed;
  notice($('#auth-response'),'');
  $$('.auth-tabs button').forEach(button => {
    button.setAttribute('aria-pressed',String(button.dataset.auth === (mode === 'verify' ? 'phone' : mode)));
  });
  if (signed) {
    $('#auth-fields').innerHTML = '<p>أنت مسجّل الدخول باسم <bdi>' +
      h(session.user.email || session.user.phone || 'حساب رصف') + '</bdi>.</p><a href="#orders" class="button solid" data-account-orders>طلباتي</a>';
    $('[data-account-orders]').addEventListener('click',() => dialog.close());
    return;
  }
  const controls = {
    email:'<label>البريد الإلكتروني <input type="email" dir="ltr" name="email" autocomplete="email" required></label>',
    current:'<label>كلمة المرور <input type="password" dir="ltr" name="password" autocomplete="current-password" required></label>',
    next:'<label>كلمة المرور الجديدة <input type="password" dir="ltr" name="password" autocomplete="new-password" minlength="8" maxlength="72" required></label>',
    phone:'<label>رقم الهاتف مع رمز الدولة <input type="tel" dir="ltr" name="phone" autocomplete="tel" placeholder="+9677XXXXXXXX" pattern="\\+[1-9][0-9]{7,14}" required></label>',
    code:'<label>رمز التحقق <input type="text" dir="ltr" name="token" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6,8}" required></label>'
  };
  const rows = {
    login:controls.email + controls.current, signup:controls.email + controls.next,
    phone:controls.phone, verify:'<p class="muted">أدخل الرمز المرسل إلى <bdi>' + h(smsNumber) + '</bdi>.</p>' + controls.code,
    reset:controls.email, password:controls.next
  };
  const buttons = { login:'دخول',signup:'إنشاء الحساب',phone:'إرسال الرمز',verify:'تحقق',reset:'إرسال رابط الاستعادة',password:'حفظ كلمة المرور' };
  $('#auth-fields').innerHTML = '<form class="stack">' + rows[mode] +
    '<button class="button solid full" type="submit">' + buttons[mode] + '</button></form>';
  const form = $('#auth-fields form');
  form.addEventListener('submit',event => void submit(event,$('#auth-response'),async () => {
    const input = asObject(form);
    if (mode === 'login') {
      data(await api.auth.signInWithPassword(input));
      dialog.close();
    } else if (mode === 'signup') {
      const response = data(await api.auth.signUp({ ...input, options:{ emailRedirectTo:authReturn() } }));
      if (response.session) dialog.close();
      else notice($('#auth-response'),'إذا أمكن تسجيل البريد، سيصلك رابط للتأكيد. افتحه في هذا المتصفح.');
    } else if (mode === 'phone') {
      data(await api.auth.signInWithOtp({ phone:input.phone }));
      smsNumber = input.phone;
      showAuth('verify');
      notice($('#auth-response'),'أرسلنا رمز التحقق.');
    } else if (mode === 'verify') {
      data(await api.auth.verifyOtp({ phone:smsNumber,token:input.token,type:'sms' }));
      smsNumber = '';
      dialog.close();
    } else if (mode === 'reset') {
      data(await api.auth.resetPasswordForEmail(input.email,{ redirectTo:authReturn() }));
      notice($('#auth-response'),'إذا كان البريد مسجلًا، سيصلك رابط الاستعادة. افتحه في هذا المتصفح.');
    } else if (mode === 'password') {
      data(await api.auth.updateUser({ password:input.password }));
      showAuth('login');
      notice($('#auth-response'),'تم تحديث كلمة المرور.');
    }
  }));
}
$('#open-account').addEventListener('click',() => openAccount(authMode === 'password' ? 'password' : 'login'));
$$('[data-auth]').forEach(button => button.addEventListener('click',() => showAuth(button.dataset.auth)));
$('#google-login').addEventListener('click',async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    data(await api.auth.signInWithOAuth({ provider:'google',options:{ redirectTo:authReturn() } }));
  } catch (error) { notice($('#auth-response'),explain(error)); }
  finally { button.disabled = false; }
});
$('#sign-out').addEventListener('click',async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    data(await api.auth.signOut());
    dialog.close();
  } catch (error) { notice($('#auth-response'),explain(error)); }
  finally { button.disabled = false; }
});
let accountVersion = 0;
api.auth.onAuthStateChange((event,next) => {
  const changed = session?.user.id !== next?.user.id;
  session = next;
  if (changed) {
    staff = false;
    $('[data-page="admin"]').hidden = true;
    currentOrder = adminOrder = editProduct = draft = shopRequest = undefined;
    for (const form of [quoteForm,cartForm]) {
      if (!next) {
        form.reset();
        form.elements.delivery.dispatchEvent(new Event('change'));
      }
    }
  }
  $('#open-account').textContent = next ? 'حسابي' : 'تسجيل الدخول';
  if (event === 'PASSWORD_RECOVERY') openAccount('password');
  if (!changed && event !== 'INITIAL_SESSION') return;
  const version = ++accountVersion;
  setTimeout(async () => {
    let allowed = false;
    if (next) {
      try { allowed = data(await api.rpc('is_staff')) === true; }
      catch { /* Customer mode is the safe default. */ }
    }
    if (version !== accountVersion) return;
    staff = allowed;
    $('[data-page="admin"]').hidden = !staff;
    void renderPage();
  },0);
});

async function loadSettings() {
  settings = data(await api.from('shop_settings').select('*').eq('singleton',true).single());
  const node = $('#business-contact');
  if (settings.contact || settings.workshop) {
    node.innerHTML = (settings.contact ? 'التواصل <bdi>' + h(settings.contact) + '</bdi>' : '') +
      (settings.workshop ? ' · ' + linkedAddress(settings.workshop) : '');
  } else node.textContent = 'طباعة ثلاثية الأبعاد حسب الطلب';
  renderQuote();
  renderCart();
}
async function renderPage() {
  const active = route();
  const version = ++pageVersion;
  ++detailVersion;
  $$('[data-screen]').forEach(section => { section.hidden = section.id !== 'page-' + active; });
  $$('[data-page]').forEach(link => {
    if (link.dataset.page === active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  if (active === 'orders') await loadOrders(version);
  if (active === 'admin') await loadAdmin(version);
  if (active === 'store') {
    $('#products').textContent = 'جارٍ تحميل المتجر.';
    try {
      const items = data(await api.from('products').select('*').eq('active',true).order('created_at',{ascending:false}).limit(300));
      if (version !== pageVersion) return;
      products = items;
      for (const id of cart.keys()) {
        if (!items.some(item => item.id === id)) cart.delete(id);
      }
      renderStore();
    } catch (error) {
      if (version === pageVersion) $('#products').textContent = explain(error);
    }
  }
}
window.addEventListener('hashchange',() => { window.scrollTo(0,0); void renderPage(); });
void renderPage();
loadSettings().catch(() => {
  $('#quote-breakdown').innerHTML = '<div><dt>تعذّر تحميل تسعير الورشة. يمكنك إرسال الملف للمراجعة.</dt></div>';
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

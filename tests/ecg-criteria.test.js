// Перевіряє, що кожен стан намальований відповідно до опублікованих ЕКГ-критеріїв.
// Запуск: node --test tests/ecg-criteria.test.js     (без залежностей; рушій береться прямо з index.html)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const htmlPath = process.env.ECG_SOURCE || path.join(__dirname, '..', 'index.html');
const src = fs.readFileSync(htmlPath, 'utf8');
const engine = src.slice(src.indexOf('// ENGINE:START'), src.indexOf('// ENGINE:END'));
const E = vm.runInNewContext(`(() => { ${engine}
 return { LEAD_NAMES, LEAD_IDX, ECG_MODELS, modelOf, ventricularWave, atrialWave, flutterWave, createRhythm, prAt, fitTrace, intervalsOf, labelQrs, SAMPLE_MS }; })()`, { Math, Map });

const ALL = E.LEAD_NAMES;
const LITFL = p => `https://litfl.com/${p}/`;

function lead(mode, name) {
 const M = E.modelOf(mode), w = E.ventricularWave(mode, 1), y = Array.from(w.y[E.LEAD_IDX[name]]);
 const at = ms => y[Math.round(ms/E.SAMPLE_MS)];
 const n = M.qrs/E.SAMPLE_MS, qrs = y.slice(0, n), waves = E.labelQrs(y, n);
 const amp = l => Math.max(0, ...waves.filter(x=>x.label===l).map(x=>x.peak));
 const width = l => waves.filter(x=>x.label===l).reduce((a,x)=>a+(x.to-x.from+1)*E.SAMPLE_MS, 0);
 const tw = y.slice(M.tOn/E.SAMPLE_MS, M.te/E.SAMPLE_MS);
 const hi = Math.max(...tw), lo = Math.min(...tw);
 return { M, y, up: Math.max(0,...qrs), dn: -Math.min(0,...qrs), q: amp('Q')+amp('QS'), qw: width('Q')+width('QS'),
  r: amp('R'), rw: width('R'), s: amp('S'), sw: width('S'), r2: amp('R2'), qs: amp('QS'),
  net: Math.max(...qrs)+Math.min(...qrs), j: at(M.qrs+4), st: at(M.qrs+60), t: hi>-lo ? hi : lo };
}
const each = (mode, leads, f) => leads.forEach(l => f(lead(mode,l), `${mode} ${l}`));
const elevated = (mode, leads, min=0.5) => each(mode, leads, (x,m)=>assert.ok(x.st>=min, `${m}: ST має бути ≥ +${min} мм, а є ${x.st.toFixed(1)}`));
const depressed = (mode, leads, min=0.5) => each(mode, leads, (x,m)=>assert.ok(x.st<=-min, `${m}: ST має бути ≤ -${min} мм, а є ${x.st.toFixed(1)}`));
const iso = (mode, leads) => each(mode, leads, (x,m)=>assert.ok(Math.abs(x.st)<0.5, `${m}: ST має бути на ізолінії, а є ${x.st.toFixed(1)}`));
const tUp = (mode, leads) => each(mode, leads, (x,m)=>assert.ok(x.t>0.3, `${m}: T має бути позитивним, а є ${x.t.toFixed(1)}`));
const tDown = (mode, leads) => each(mode, leads, (x,m)=>assert.ok(x.t<-0.3, `${m}: T має бути негативним, а є ${x.t.toFixed(1)}`));
const pathQ = (mode, leads) => each(mode, leads, (x,m)=>assert.ok(x.qw>=40 && (x.qs || x.q>=0.25*x.r), `${m}: потрібен патологічний Q (≥40 мс, ≥1/4 R), а є ${x.q.toFixed(1)} мм / ${x.qw} мс`));
const noPathQ = (mode, leads) => each(mode, leads, (x,m)=>assert.ok(!(x.qw>=40 && x.q>=0.25*x.r), `${m}: патологічного Q бути не повинно (${x.q.toFixed(1)} мм / ${x.qw} мс)`));
const run = (mode, hr, ms=12000) => { const r = E.createRhythm(mode, ()=>hr); r.prepare(ms); return r.events().filter(e=>e.at<ms); };
const vAt = ev => ev.filter(e=>e.v).map(e=>e.at);
const pAt = ev => ev.filter(e=>e.p).map(e=>e.at);
const diffs = a => a.slice(1).map((x,i)=>x-a[i]);

test('Закони Ейнтховена і Гольдбергера виконуються в усіх станах', () => {
 for (const mode of Object.keys(E.ECG_MODELS)) {
  const y = E.ventricularWave(mode,1).y;
  for (let i=0;i<y[0].length;i+=5) {
   assert.ok(Math.abs(y[0][i]+y[2][i]-y[1][i])<1e-3, `${mode}: I + III = II`);
   assert.ok(Math.abs(y[3][i]+y[4][i]+y[5][i])<1e-3, `${mode}: aVR + aVL + aVF = 0`);
  }
 }
});

test(`Норма: P, T, PQ, QRS, QT - ${LITFL('normal-sinus-rhythm-ecg-library')} ${LITFL('t-wave-ecg-library')}`, () => {
 tUp('normal', ALL.filter(l=>!['aVR','V1','III'].includes(l))); tDown('normal', ['aVR','V1']); iso('normal', ALL); noPathQ('normal', ALL.filter(l=>l!=='aVR'));
 const p = E.atrialWave('normal',160).y, mid = 22;
 assert.ok(p[0][mid]>0 && p[1][mid]>0 && p[3][mid]<0, 'P позитивний у I, II і негативний в aVR');
 const M = E.modelOf('normal'); assert.ok(M.pr>=120 && M.pr<=200 && M.qrs<100 && M.te/Math.sqrt(0.8)<440);
 const r = ['V1','V2','V3','V4'].map(l=>lead('normal',l).r); assert.deepEqual(r, [...r].sort((a,b)=>a-b), 'R наростає V1-V4');
});

test(`Передній STEMI - ${LITFL('anterior-myocardial-infarction-ecg-library')}`, () => {
 elevated('stemi_ant', ['V1','V2','V3','V4'], 1.5); elevated('stemi_ant', ['V5','I','aVL']);
 depressed('stemi_ant', ['III','aVF']); pathQ('stemi_ant', ['V1','V2']); tUp('stemi_ant', ['V2','V3','V4']);
 assert.ok(lead('stemi_ant','V3').r<3, 'R у V3 < 3 мм'); assert.ok(lead('stemi_ant','III').st<=-1);
});
test(`Нижній STEMI - ${LITFL('inferior-stemi-ecg-library')}`, () => {
 elevated('stemi_inf', ['II','III','aVF'], 1.5); depressed('stemi_inf', ['I','aVL']); tDown('stemi_inf', ['aVL']);
 iso('stemi_inf', ['V1','V2','V3','V4','V5','V6']); assert.ok(lead('stemi_inf','III').st>lead('stemi_inf','II').st, 'III > II (ПКА)');
});
test(`Бічний STEMI - ${LITFL('lateral-stemi-ecg-library')}`, () => {
 elevated('stemi_lat', ['I','aVL','V5','V6'], 1); depressed('stemi_lat', ['III','aVF']); iso('stemi_lat', ['V1','V2','V3']);
});
test(`Задній ІМ - ${LITFL('posterior-myocardial-infarction-ecg-library')}`, () => {
 depressed('stemi_post', ['V1','V2','V3'], 0.9); tUp('stemi_post', ['V1','V2','V3']); iso('stemi_post', ['I','II','III','aVF','V5','V6']);
 each('stemi_post', ['V1','V2','V3'], (x,m)=>{ assert.ok(x.q===0 && x.r>x.s && x.up>x.dn && x.rw>30, `${m}: домінантний R без Q, R > 30 мс`); assert.ok(Math.abs(x.j-x.st)<0.2, `${m}: депресія горизонтальна`); });
});
test(`ІМ правого шлуночка - ${LITFL('right-ventricular-infarction-ecg-library')}`, () => {
 elevated('stemi_rv', ['II','III','aVF','V1'], 1); depressed('stemi_rv', ['I','aVL','V2']);
 assert.ok(lead('stemi_rv','III').st>lead('stemi_rv','II').st, 'III > II');
});
test(`NSTEMI - ${LITFL('myocardial-ischaemia-ecg-library')}`, () => {
 depressed('nstemi', ['I','II','V4','V5','V6']); tDown('nstemi', ['I','aVL','V4','V5','V6']); elevated('nstemi', ['aVR']); noPathQ('nstemi', ALL.filter(l=>l!=='aVR'));
 each('nstemi', ['V4','V5','V6'], (x,m)=>assert.ok(Math.abs(x.j-x.st)<0.3, `${m}: депресія горизонтальна`));
});
test(`ГЛШ зі strain - ${LITFL('left-ventricular-hypertrophy-lvh-ecg-library')}`, () => {
 assert.ok(lead('lvh','V1').s+lead('lvh','V5').r>=35, 'Соколов-Лайон ≥ 35 мм');
 depressed('lvh', ['I','aVL','V5','V6']); tDown('lvh', ['I','aVL','V5','V6']); elevated('lvh', ['V1','V2','V3']); tUp('lvh', ['V1','V2','V3']);
});
test('Аортальний стеноз: strain (ST ≥ 1 мм і асиметрична інверсія T у I, aVL, V5, V6) - https://www.researchsquare.com/article/rs-2684326/v1', () => {
 assert.ok(lead('valve_calc','V1').s+lead('valve_calc','V5').r>=35);
 depressed('valve_calc', ['I','aVL','V5','V6'], 1); tDown('valve_calc', ['I','aVL','V5','V6']); noPathQ('valve_calc', ['I','aVL','V5','V6']);
});
test(`Старий ІМ: Q за локалізацією - ${LITFL('q-wave-ecg-library')} https://en.ecgpedia.org/wiki/Pathologic_Q_Waves`, () => {
 pathQ('infarct', ['II','III','aVF']); tDown('infarct', ['II','III','aVF']); noPathQ('infarct', ['I','aVL','V2','V3','V4','V5','V6']);
 pathQ('infarct_ant', ['V1','V2','V3','V4']); tDown('infarct_ant', ['V1','V2','V3','V4']); noPathQ('infarct_ant', ['I','II','III','aVL','aVF','V6']);
 pathQ('infarct_lat', ['I','aVL','V5','V6']); tDown('infarct_lat', ['I','aVL','V5','V6']); noPathQ('infarct_lat', ['II','III','aVF','V2','V3','V4']);
 each('infarct_post', ['V1','V2'], (x,m)=>assert.ok(x.q===0 && x.r>x.s && x.up>x.dn && x.rw>40, `${m}: R > S без Q, R > 40 мс`)); tUp('infarct_post', ['V1','V2','V3']);
 ['infarct','infarct_ant','infarct_lat','infarct_post'].forEach(m=>iso(m, ALL));
});
test(`Перикардит - ${LITFL('pericarditis-ecg-library')}`, () => {
 elevated('pericarditis', ['I','II','aVF','V2','V3','V4','V5','V6']); depressed('pericarditis', ['aVR']);
 const M = E.modelOf('pericarditis'), pr = Array.from(E.atrialWave('pericarditis',M.pr).y, y=>y[(M.pr-20)/2]);
 ['I','II','aVF','V4','V5','V6'].forEach(l=>assert.ok(pr[E.LEAD_IDX[l]]<=-0.3, `${l}: депресія PQ`)); assert.ok(pr[3]>=0.3, 'aVR: елевація PQ');
 const v6 = lead('pericarditis','V6'); assert.ok(v6.st/v6.t>0.25, 'ST/T у V6 > 0.25');
 ['II','V5'].forEach(l=>{ const x = lead('pericarditis',l), y=x.y, a=y[90/2], b=y[180/2], c=y[270/2]; assert.ok(b<(a+c)/2, `${l}: елевація ввігнута`); });
});
test(`ТЕЛА: S1Q3T3 - ${LITFL('ecg-changes-in-pulmonary-embolism')}`, () => {
 const I = lead('pe','I'), III = lead('pe','III'); assert.ok(I.s>=1.5, 'S у I'); assert.ok(III.q>=1, `Q у III (${III.q.toFixed(1)})`); assert.ok(III.t<-0.5, 'T у III негативний');
 tDown('pe', ['V1','V2','V3','V4']); assert.ok(lead('pe','V1').r2>0, "rsR' у V1"); assert.ok(E.atrialWave('pe',150).y[1][22]>2.5, 'P-pulmonale > 2.5 мм у II');
});
test(`БЛНПГ - ${LITFL('left-bundle-branch-block-lbbb-ecg-library')}`, () => {
 assert.ok(E.modelOf('lbbb').qrs>=120); each('lbbb', ['V1','V2','V3'], (x,m)=>{ assert.ok(x.net<-5, m); assert.ok(x.st>0 && x.st<0.25*x.dn, `${m}: елевація < 25% S`); }); tUp('lbbb', ['V1','V2','V3']);
 each('lbbb', ['I','aVL','V5','V6'], (x,m)=>assert.ok(x.net>3 && x.q===0, `${m}: монофазний R без Q`)); depressed('lbbb', ['I','V5','V6']); tDown('lbbb', ['I','aVL','V5','V6']);
});
test(`БПНПГ - ${LITFL('right-bundle-branch-block-rbbb-ecg-library')}`, () => {
 assert.ok(E.modelOf('rbbb').qrs>120); assert.ok(lead('rbbb','V1').r2>lead('rbbb','V1').r, "rsR' у V1"); tDown('rbbb', ['V1','V2','V3']);
 each('rbbb', ['I','aVL','V5','V6'], (x,m)=>assert.ok(x.s>=1 && x.sw>=40, `${m}: широкий S (${x.s.toFixed(1)} мм, ${x.sw} мс)`));
});
test(`WPW тип A - ${LITFL('pre-excitation-syndromes-ecg-library')}`, () => {
 const M = E.modelOf('wpw'); assert.ok(M.pr<120 && M.qrs>110);
 ALL.filter(l=>/^V/.test(l)).forEach(l=>assert.ok(lead('wpw',l).y[15]>0.5, `${l}: дельта позитивна`));
 const v1 = lead('wpw','V1'); assert.ok(v1.up>v1.dn && v1.r>v1.s, 'домінантний R у V1'); tDown('wpw', ['V1','V2','V3']); assert.ok(lead('wpw','aVL').y[15]<0, 'псевдо-Q в aVL');
});
test(`АВ-блокада I - ${LITFL('first-degree-heart-block-ecg-library')}`, () => { [50,75,120,150].forEach(hr=>assert.ok(E.prAt('avblock1',60000/hr)>200, `PQ > 200 мс при ЧСС ${hr}`)); });
test('PQ нормальних станів лишається 120-200 мс на всьому повзунку ЧСС', () => { [30,75,150,200].forEach(hr=>{ const p=E.prAt('normal',60000/hr); assert.ok(p>=120&&p<=200, `${hr}: ${p}`); }); assert.ok(E.prAt('wpw',2000)<120); });
test(`Гіпокаліємія - ${LITFL('hypokalaemia-ecg-library')}`, () => {
 each('hypok', ['II','V2','V3','V4','V5'], (x,m)=>{ assert.ok(x.st<=-0.4, `${m}: депресія ST`); assert.ok(Math.abs(x.t)<1.5, `${m}: T сплощений`); });
 ['V2','V3'].forEach(l=>{ const M=E.modelOf('hypok'), x=lead('hypok',l); assert.ok(x.y[Math.round((M.te+75)/E.SAMPLE_MS)]>x.t, `${l}: U вища за T`); });
});
test(`Гіперкаліємія - ${LITFL('hyperkalaemia-ecg-library')}`, () => {
 each('hyperk', ['V2','V3','V4'], (x,m)=>{ assert.ok(x.t>=8, m); const w=x.y.filter((v,i)=>i>60&&v>x.t/2).length*2; assert.ok(w<100, `${m}: T вузький (${w} мс)`); });
 assert.ok(E.atrialWave('hyperk',190).y[1][27]<0.6, 'P сплощений');
});
test('Стимуляція з верхівки ПШ - https://en.ecgpedia.org/wiki/Pacemaker https://www.ecgbook.com/ecg-localization-pacing/', () => {
 ['vvi','ddd'].forEach(m=>{ each(m, ['II','III','aVF','V1'], (x,n)=>assert.ok(x.net<-3, `${n}: QRS негативний`)); assert.ok(lead(m,'I').net>0 && lead(m,'V6').net>0); tUp(m, ['II','III','aVF','V1']); assert.ok(E.modelOf(m).qrs>=120); });
});
test('AAI: спайк перед кожним P, власний вузький QRS - https://en.ecgpedia.org/wiki/Pacemaker', () => {
 const ev = run('aai', 75), sp = ev.filter(e=>e.spike).map(e=>e.at), p = pAt(ev), v = vAt(ev);
 assert.ok(sp.length>10 && Math.abs(sp.length-p.length)<=1 && Math.abs(p.length-v.length)<=1, `спайків ${sp.length}, P ${p.length}, QRS ${v.length}`);
 p.forEach(x=>assert.ok(sp.some(a=>x-a>=0 && x-a<=20), 'спайк безпосередньо перед P'));
 assert.ok(E.modelOf('aai').qrs<120);
 E.LEAD_NAMES.forEach(l=>assert.deepEqual(lead('aai',l).y, lead('normal',l).y, `${l}: шлуночковий комплекс як у нормі`));
});
test('Бівентрикулярна стимуляція - https://pmc.ncbi.nlm.nih.gov/articles/PMC5840759/', () => {
 assert.ok(lead('crt','V1').net>0 && lead('crt','I').q>0 && E.modelOf('crt').qrs<E.modelOf('ddd').qrs);
});
test(`ШТ - ${LITFL('ventricular-tachycardia-monomorphic-ecg-library')}`, () => {
 assert.ok(E.modelOf('vt').qrs>160); assert.ok(lead('vt','I').net<0 && lead('vt','aVF').net<0 && lead('vt','aVR').net>0, 'північно-західна вісь');
 assert.ok(lead('vt','V1').s===0 && lead('vt','V6').net<0); assert.equal(pAt(run('vt',155)).length, 0);
});
test(`Екстрасистола - ${LITFL('premature-ventricular-complex-pvc-ecg-library')}`, () => {
 assert.ok(E.modelOf('_pvc').qrs>=120); each('_pvc', ['I','II','V1','V6'], (x,m)=>assert.ok(x.net*x.t<0 && x.net*x.st<0, `${m}: дискордантні ST-T`));
 const ev = run('pvc',75).filter(e=>e.v), norm = ev.filter(e=>e.wave.qrs===90).map(e=>e.at), ect = ev.filter(e=>e.wave.qrs===150);
 assert.ok(ect.length>3, 'екстрасистоли присутні'); diffs(norm).forEach(d=>assert.ok(Math.abs(d-1600)<5, `повна компенсаторна пауза = 2 R-R (${d})`));
});
test(`Мобітц I - ${LITFL('av-block-2nd-degree-mobitz-i-wenckebach-phenomenon')}`, () => {
 const ev = run('mobitz1',75), p = pAt(ev), v = vAt(ev), pr = p.slice(0,3).map((t,i)=>v[i]-t);
 assert.ok(pr[0]<pr[1] && pr[1]<pr[2], `PQ наростає: ${pr}`); assert.ok(diffs(p).every(d=>Math.abs(d-800)<2), 'P-P сталий');
 assert.ok(v[2]-v[1]<v[1]-v[0], 'R-R вкорочується'); assert.ok(p.length>v.length, 'є випадіння QRS'); assert.ok(Math.abs(v.length/p.length-0.75)<0.06, 'проведення 4:3');
});
test(`Мобітц II - ${LITFL('av-block-2nd-degree-mobitz-ii-hay-block')}`, () => {
 const ev = run('mobitz2',70), p = pAt(ev), v = vAt(ev), rr = 60000/70;
 assert.ok(p.length>v.length); v.forEach(x=>assert.ok(p.some(t=>Math.abs(x-t-E.prAt('mobitz2',rr))<1), 'PQ сталий'));
 diffs(v).forEach(d=>{ const k=d/rr; assert.ok(Math.abs(k-Math.round(k))<0.01, 'пауза кратна R-R'); }); assert.ok(E.modelOf('mobitz2').qrs>=120);
});
test(`АВ-блокада III - ${LITFL('av-block-3rd-degree-complete-heart-block')} ${LITFL('ventricular-escape-rhythm-ecg-library')}`, () => {
 const ev = run('avblock',80,20000), p = diffs(pAt(ev)), v = vAt(ev), dv = diffs(v);
 assert.ok(p.every(d=>Math.abs(d-750)<2)); const bpm = 60000/dv[0]; assert.ok(dv.every(d=>Math.abs(d-dv[0])<2) && bpm>=20 && bpm<=40); assert.ok(E.modelOf('avblock').qrs>=120);
 const prs = v.map(x=>x-Math.max(...pAt(ev).filter(t=>t<=x))); assert.ok(Math.max(...prs)-Math.min(...prs)>200, 'P і QRS не пов\'язані');
});
test(`Фібриляція - ${LITFL('atrial-fibrillation-ecg-library')}`, () => { const d = diffs(vAt(run('afib',110,20000))); assert.ok(Math.max(...d)-Math.min(...d)>200); assert.equal(pAt(run('afib',110)).length,0); const mean=d.reduce((a,b)=>a+b)/d.length; assert.ok(Math.abs(60000/mean-110)<12, `середня ЧСС ${60000/mean}`); });
test(`Тріпотіння - ${LITFL('atrial-flutter-ecg-library')}`, () => {
 const ev = run('aflutter',150), f = ev.filter(e=>e.f); assert.ok(Math.abs(60000/diffs(f.map(e=>e.at))[0]-300)<5); assert.ok(Math.abs(f.length/vAt(ev).length-2)<0.1, 'проведення 2:1');
 const y = E.flutterWave(200).y, ext = l=>{ const a=y[E.LEAD_IDX[l]], hi=Math.max(...a), lo=Math.min(...a); return hi>-lo?hi:lo; }; ['II','III','aVF'].forEach(l=>assert.ok(ext(l)<-1, l)); assert.ok(ext('V1')>0.5);
});
test(`Синусова аритмія - ${LITFL('sinus-arrhythmia-ecg-library')}`, () => { const ev=run('sinusarr',70,20000), d=diffs(pAt(ev)); assert.ok(Math.max(...d)-Math.min(...d)>120); const v=vAt(ev); assert.ok(pAt(ev).slice(0,v.length).every((t,i)=>v[i]-t<=200)); });
test('Напрямок домінантного QRS у кожному стані', () => {
 const positive = { normal:['I','II','V4','V5','V6'], stemi_ant:['I','II','V4','V5','V6'], stemi_inf:['I','II','V5','V6'], stemi_lat:['I','II','V5','V6'], stemi_post:['I','II','V5','V6'], stemi_rv:['I','II','V5','V6'],
  nstemi:['I','II','V4','V5','V6'], lvh:['I','II','aVL','V5','V6'], valve_calc:['I','II','aVL','V5','V6'], pericarditis:['I','II','V4','V5','V6'], infarct_post:['I','II','V5','V6'], hyperk:['I','II','V5','V6'], hypok:['I','II','V5','V6'],
  rbbb:['I','II','V1','V5','V6'], wpw:['II','V1','V5','V6'], lbbb:['I','aVL','V5','V6'], vt:['aVR','V1'], crt:['V1'] };
 const negative = { normal:['aVR','V1','V2'], stemi_ant:['V1','V2','V3'], stemi_inf:['aVR','V1','V2'], stemi_lat:['aVR','V1','V2'], stemi_rv:['aVR','V1','V2'], nstemi:['aVR','V1','V2'], lvh:['aVR','V1','V2','V3'], valve_calc:['aVR','V1','V2','V3'],
  pericarditis:['aVR','V1','V2'], hyperk:['aVR','V1','V2'], hypok:['aVR','V1','V2'], pe:['V2','V3'], lbbb:['V1','V2','V3'], vt:['I','II','aVF','V5','V6'], crt:['I','V6'] };
 for (const [m,ls] of Object.entries(positive)) each(m, ls, (x,n)=>assert.ok(x.up>x.dn, `${n}: QRS має бути переважно позитивним (+${x.up.toFixed(1)}/-${x.dn.toFixed(1)})`));
 for (const [m,ls] of Object.entries(negative)) each(m, ls, (x,n)=>assert.ok(x.dn>x.up, `${n}: QRS має бути переважно негативним (+${x.up.toFixed(1)}/-${x.dn.toFixed(1)})`));
 assert.ok(lead('rbbb','V2').r2>lead('rbbb','V2').r); assert.ok(lead('hyperk','V3').r>lead('hyperk','V3').s && lead('hyperk','V3').q===0);
});

test('Дискордантні ST-T при широких комплексах - https://litfl.com/left-bundle-branch-block-lbbb-ecg-library/', () => {
 const wide = { lbbb:['I','aVL','V1','V2','V3','V5','V6'], vvi:['I','II','III','aVF','V1','V2','V3'], ddd:['I','II','III','aVF','V1','V2','V3'], crt:['I','V1','V6'], vt:['I','II','aVF','aVR','V1','V2','V5','V6'], _pvc:['I','II','V1','V2','V5','V6'] };
 for (const [m,ls] of Object.entries(wide)) each(m, ls, (x,n)=>assert.ok(x.net*x.t<0, `${n}: T має бути протилежним до QRS`));
 tUp('rbbb', ['I','V5','V6']); tUp('wpw', ['I','V5','V6']);
});

test('Крива завжди вміщується в екран монітора', () => { for (const mode of Object.keys(E.ECG_MODELS).filter(m=>m[0]!=='_')) for (let l=0;l<12;l++) for (const h of [200,250]) { const {gain,base}=E.fitTrace(mode,l,h,10,h/2+10); const r=E.createRhythm(mode,()=>75); r.prepare(6000); for(let t=0;t<6000;t+=4){const y=base-r.at(t,l).y*10*gain; assert.ok(y>=0&&y<=h, `${mode} ${ALL[l]} h=${h}: ${y.toFixed(0)}`);} } });

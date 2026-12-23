'use strict';
const node = id => document.getElementById(id);
const output = document.querySelector('output');
const day = 86400000;
const start = Date.UTC(2026, 1, 1);
const events = Array.from({length: 300}, (_, i) => ({
  title: ['Planning', 'Review', 'Support'][i % 3],
  start: start + i * day / 3 + 1800000,
  duration: '01:00'
}));
const readings = Array.from({length: 14400}, (_, i) => [start + i * 3600000, Math.sin(i / 24) + Math.cos(i / 300)]);
const updated = readings.map(([t, y], i) => [t + day, y + (i % 17) / 17]);
const history = Array.from({length: 43800}, (_, i) => [start + i * 7200000, i % 241]);
const coldTimes = Array.from({length: 100000}, (_, i) => Date.UTC(2000, 0, 1, 12) + i * 8 * day);
let calendar, chart;

// Called on a fresh document for each measured sample. Input validation runs
// outside the timed region. Only one local getter is used per timestamp.
function coldLoop() {
  let sum = 0;
  for (const t of coldTimes) sum += new Date(t).getHours();
  return sum;
}
const actions = {
  open() {
    calendar = new FullCalendar.Calendar(node('calendar'), {
      initialView: 'dayGridMonth', initialDate: '2026-03-15',
      now: '2026-03-15T12:00:00', locale: 'en', height: 540, events, dayMaxEvents: 2
    });
    calendar.render();
  },
  next() { calendar.next(); },
  draw() {
    chart = echarts.init(node('chart'));
    chart.setOption({
      animation: false, xAxis: {type: 'time'}, yAxis: {type: 'value'},
      series: [{type: 'line', data: readings, showSymbol: false, progressive: 0}]
    });
  },
  update() { chart.setOption({series: [{data: updated}]}); },
  group() {
    const groups = new Map();
    for (const [t, value] of history) {
      const d = new Date(t);
      const key = 10000 * d.getFullYear() + 100 * (d.getMonth()+1) + d.getDate();
      groups.set(key, (groups.get(key) || 0) + value);
    }
    output.value = String(groups.size);
  },
  cold() { output.value = String(coldLoop()); }
};
const longTasks = [];
const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries()));
observer.observe({type: 'longtask'});
const twoFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
for (const [name, action] of Object.entries(actions)) {
  node(name).onclick = () => {
    window.result = (async () => {
      const t0 = performance.now();
      action();
      const sync = performance.now() - t0;
      await twoFrames();
      const t1 = performance.now();
      longTasks.push(...observer.takeRecords());
      const overlaps = longTasks.filter(entry => entry.startTime < t1 && entry.startTime + entry.duration > t0);
      return {
        elapsed: t1 - t0, sync,
        longCount: overlaps.length, longMs: overlaps.reduce((sum, entry) => sum + entry.duration, 0)
      };
    })();
  };
}
window.invoke = async name => {
  node(name).click();
  return window.result;
};
window.check = name => {
  if (name === 'open' || name === 'next') {
    if (!document.querySelector('.fc-daygrid-event') || !calendar.getEvents().length) throw Error('Calendar empty');
    return calendar.view.title;
  }
  if (name === 'draw' || name === 'update') {
    const data = chart.getOption().series[0].data;
    if (!node('chart').querySelector('canvas') || data.length !== readings.length) throw Error('Chart empty');
    return data[0][0];
  }
  return Number(output.value);
};
window.inputs = () => ({
  count: coldTimes.length, from: coldTimes[0], step: coldTimes[1] - coldTimes[0],
  strictlySpaced: coldTimes.every((t, i) => !i || t - coldTimes[i - 1] === 8 * day),
  calendar: FullCalendar.version, chart: echarts.version
});
window.ready = document.fonts.ready.then(twoFrames);

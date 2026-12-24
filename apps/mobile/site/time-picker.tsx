import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

/** Date, time and month fields: the installed app has no picker of the phone, so this one is drawn here. */
const LOCALE: Record<string, string> = { EN: 'en-IN', HI: 'hi-IN', HINGLISH: 'en-IN' };
const two = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

export function showTime(type: string, value: string): string {
  const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${two(h % 12 || 12)}:${two(m)} ${h < 12 ? 'am' : 'pm'}`; };
  if (!value) return type === 'time' ? '--:-- --' : type === 'month' ? '-------- ----' : type === 'date' ? 'dd/mm/yyyy' : 'dd/mm/yyyy, --:-- --';
  if (type === 'time') return clock(value);
  if (type === 'month') { const [y, m] = value.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); }
  const [day, time] = value.split('T');
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}${time ? `, ${clock(time)}` : ''}`;
}

export function TimePicker({ type, value, min, max, language, clearable, onPick, onClose }: {
  type: string; value: string; min?: string; max?: string; language: string; clearable: boolean; onPick: (value: string) => void; onClose: () => void;
}) {
  const withDay = type !== 'time';
  const withTime = type === 'time' || type === 'datetime-local';
  const [givenDay, givenTime] = type === 'time' ? ['', value] : value.split('T');
  const now = new Date();
  const [day, setDay] = useState(type === 'month' && givenDay ? `${givenDay}-01` : givenDay || iso(min && min.slice(0, 10) > iso(now) ? new Date(`${min.slice(0, 10)}T00:00`) : now));
  const [time, setTime] = useState(givenTime?.slice(0, 5) || (type === 'datetime-local' ? `${two(now.getHours())}:${two(now.getMinutes())}` : '10:00'));
  const [year, month] = day.split('-').map(Number);
  const [shown, setShown] = useState({ year, month });
  const words = LOCALE[language] ?? 'en-IN';
  const first = new Date(shown.year, shown.month - 1, 1);
  const count = new Date(shown.year, shown.month, 0).getDate();
  const days = [...Array.from({ length: first.getDay() }, () => 0), ...Array.from({ length: count }, (_, i) => i + 1)];
  const outside = (d: string) => Boolean((min && d < min.slice(0, d.length)) || (max && d > max.slice(0, d.length)));
  const turn = (by: number) => setShown((s) => { const d = new Date(s.year, s.month - 1 + by, 1); return { year: d.getFullYear(), month: d.getMonth() + 1 }; });
  const [hour, minute] = time.split(':').map(Number);
  const done = () => onPick(type === 'time' ? time : type === 'month' ? `${shown.year}-${two(shown.month)}` : type === 'date' ? day : `${day}T${time}`);
  const HI = language === 'HI';
  const column = (list: Array<{ label: string; on: boolean; set: () => void }>) => (
    <ScrollView style={s.column} showsVerticalScrollIndicator={false} contentOffset={{ x: 0, y: Math.max(0, list.findIndex((l) => l.on) - 2) * 40 }}>
      {list.map((l) => <Pressable key={l.label} onPress={l.set} accessibilityRole="button" accessibilityState={{ selected: l.on }} style={[s.unit, l.on && s.on]}><Text style={[s.text, l.on && s.onText]}>{l.label}</Text></Pressable>)}
    </ScrollView>
  );
  return (
    <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.box} onPress={() => {}}>
          {withDay ? (
            <>
              <View style={s.head}>
                <Pressable onPress={() => turn(type === 'month' ? -12 : -1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Previous"><Text style={s.arrow}>‹</Text></Pressable>
                <Text style={s.title}>{type === 'month' ? shown.year : first.toLocaleDateString(words, { month: 'long', year: 'numeric' })}</Text>
                <Pressable onPress={() => turn(type === 'month' ? 12 : 1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Next"><Text style={s.arrow}>›</Text></Pressable>
              </View>
              <View style={s.grid}>
                {type === 'month' ? Array.from({ length: 12 }, (_, i) => {
                  const on = shown.month === i + 1;
                  const off = outside(`${shown.year}-${two(i + 1)}`);
                  return <Pressable key={i} disabled={off} onPress={() => setShown({ ...shown, month: i + 1 })} style={[s.month, on && s.on]}><Text style={[s.text, on && s.onText, off && s.off]}>{new Date(2024, i, 1).toLocaleDateString(words, { month: 'short' })}</Text></Pressable>;
                }) : (
                  <>
                    {Array.from({ length: 7 }, (_, i) => <Text key={`w${i}`} style={s.week}>{new Date(2024, 0, 7 + i).toLocaleDateString(words, { weekday: 'narrow' })}</Text>)}
                    {days.map((d, i) => {
                      if (!d) return <View key={`e${i}`} style={s.day} />;
                      const own = `${shown.year}-${two(shown.month)}-${two(d)}`;
                      const off = outside(own);
                      return <Pressable key={own} disabled={off} onPress={() => setDay(own)} accessibilityRole="button" accessibilityState={{ selected: own === day }} style={[s.day, own === day && s.on]}><Text style={[s.text, own === day && s.onText, off && s.off]}>{d}</Text></Pressable>;
                    })}
                  </>
                )}
              </View>
            </>
          ) : null}
          {withTime ? (
            <View style={s.clock}>
              {column(Array.from({ length: 12 }, (_, i) => { const h = i === 0 ? 12 : i; return { label: two(h), on: (hour % 12 || 12) === h, set: () => setTime(`${two((h % 12) + (hour >= 12 ? 12 : 0))}:${two(minute)}`) }; }))}
              {column([...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), minute])].sort((a, b) => a - b).map((m) => ({ label: two(m), on: minute === m, set: () => setTime(`${two(hour)}:${two(m)}`) })))}
              {column([{ label: 'AM', on: hour < 12, set: () => setTime(`${two(hour % 12)}:${two(minute)}`) }, { label: 'PM', on: hour >= 12, set: () => setTime(`${two((hour % 12) + 12)}:${two(minute)}`) }])}
            </View>
          ) : null}
          <View style={s.foot}>
            {clearable ? <Pressable onPress={() => onPick('')} accessibilityRole="button" style={s.button}><Text style={s.buttonText}>{HI ? 'हटाएँ' : 'Clear'}</Text></Pressable> : null}
            <View style={{ flex: 1 }} />
            <Pressable onPress={onClose} accessibilityRole="button" style={s.button}><Text style={s.buttonText}>{HI ? 'रद्द करें' : 'Cancel'}</Text></Pressable>
            <Pressable onPress={done} accessibilityRole="button" style={s.button}><Text style={s.buttonText}>{HI ? 'चुनें' : 'Set'}</Text></Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  box: { width: 324, maxWidth: '100%', backgroundColor: '#ffffff', borderRadius: 18, padding: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 6 },
  title: { fontSize: 17, color: '#1f1f1f', fontFamily: 'WorkSans_600SemiBold' },
  arrow: { fontSize: 28, lineHeight: 32, color: '#0b57d0', paddingHorizontal: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  week: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 12, color: '#5f5f5f', paddingVertical: 6 },
  day: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  month: { width: '25%', height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  text: { fontSize: 15, color: '#1f1f1f', fontFamily: 'WorkSans_400Regular' },
  on: { backgroundColor: '#0b57d0' },
  onText: { color: '#ffffff', fontFamily: 'WorkSans_600SemiBold' },
  off: { opacity: 0.3 },
  clock: { flexDirection: 'row', justifyContent: 'center', gap: 10, height: 200, marginTop: 8 },
  column: { width: 72, flexGrow: 0 },
  unit: { height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  buttonText: { fontSize: 15, color: '#0b57d0', fontFamily: 'WorkSans_600SemiBold' },
});

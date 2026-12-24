import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { MAX_WALK_IN_SERVICES, SALON_QUEUE_PATHS, normalizeContactName, normalizeContactPhone, summarizeServiceNames, type QueueEntryDetailDto, type SalonProfileDto, type ServiceDto, type StaffOptionDto } from '@barbercue/shared';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { newIdempotencyKey } from '../lib/idempotency';
import { useLanguage } from '../lib/language-context';
import { registerGuestQueuePushDevice } from '../lib/push-notifications';
import type { TimeParams } from '../lib/time-routes';
import { flowHref, inLine, keepGuestTicket, money, salonHref, useSalonById, useTicket } from './data';
import { useBack, useGo } from './go';
import { Agree } from './Terms';
import { SIDE, useLook } from './look';
import { momentText } from './cards';
import { Bar, Choice, Field, Frame, Ghost, Go, Photo, Quiet, Row, Sentence, Sheet, T, Wrong, type Piece } from './parts';
import { billOf, chosenOf, liveMoment, useLine, useSalon, useStaff } from './salon-data';
import { Service } from './Salon';
import { useSay } from './say';

/** Taking a place in the live line: one sentence, your name and your number. */
export default function Join() {
  const params = useRoute<RouteProp<TimeParams, 'TimeJoin'>>().params;
  const { say } = useSay();
  const back = useBack();
  const { salon, load } = useSalon(params);
  if (salon.state === 'ready') return <Form salon={salon.data} first={params.serviceIds ?? []} />;
  return (
    <Frame>
      <Bar title={say('Join the line', 'लाइन में लगें')} onBack={back} />
      <View style={{ padding: SIDE, gap: 14 }}>
        {salon.state === 'error' ? <Quiet title={say('This salon could not be opened', 'यह सैलून नहीं खुल सका')} text={salon.message ?? undefined} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} /> : <><Ghost style={{ height: 130 }} /><Ghost style={{ height: 60 }} /><Ghost style={{ height: 60 }} /></>}
      </View>
    </Frame>
  );
}

/** The services of one visit: tap to add, tap to remove. */
export function ServicesSheet({ open, salon, ids, max, onChange, onClose }: { open: boolean; salon: SalonProfileDto; ids: readonly string[]; max: number; onChange: (ids: string[]) => void; onClose: () => void }) {
  const { say } = useSay();
  const pick = (s: ServiceDto) => onChange(ids.includes(s.id) ? ids.filter((id) => id !== s.id) : ids.length >= max ? [...ids] : [...ids, s.id]);
  return (
    <Sheet open={open} title={say('What do you need?', 'आपको क्या चाहिए?')} onClose={onClose} foot={<Go title={ids.length ? say(`Done, ${ids.length} chosen`, `हो गया, ${ids.length} चुनी`) : say('Done', 'हो गया')} onPress={onClose} />}>
      {ids.length >= max ? <T style={{ marginBottom: 6 }}>{say(`Up to ${max} services in one visit`, `एक विज़िट में ज़्यादा से ज़्यादा ${max} सर्विस`)}</T> : null}
      {salon.services.map((s) => <Service key={s.id} salon={salon} service={s} on={ids.includes(s.id)} onPress={() => pick(s)} />)}
    </Sheet>
  );
}
export function StaffSheet({ open, staff, now, onPick, onClose }: { open: boolean; staff: StaffOptionDto[]; now: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const { say } = useSay();
  const pick = (id: string | null) => { onPick(id); onClose(); };
  return (
    <Sheet open={open} title={say('With whom?', 'किसके साथ?')} onClose={onClose}>
      <Choice title={say('Anyone who is free', 'जो भी खाली हो')} on={now === null} onPress={() => pick(null)} />
      {staff.map((p) => <Choice key={p.id} title={p.displayName} note={p.yearsExperience ? say(`${p.yearsExperience} years of experience`, `${p.yearsExperience} साल का अनुभव`) : p.bio ?? undefined} on={now === p.id} onPress={() => pick(p.id)} side={<Photo url={p.photoUrl} name={p.displayName} style={{ width: 46, height: 46, borderRadius: 23 }} />} />)}
    </Sheet>
  );
}

function Form({ salon, first }: { salon: SalonProfileDto; first: string[] }) {
  const { say, mid, hi } = useSay();
  const { t } = useLanguage();
  const look = useLook();
  const go = useGo();
  const back = useBack();
  const { status, user } = useAuth();
  const guest = status !== 'authenticated';
  const { ticket, loaded } = useTicket(guest ? salon.id : null);
  const other = useSalonById(ticket && ticket.entry.salonId !== salon.id ? ticket.entry.salonId : null);
  const line = useLine(salon.id);
  const m = liveMoment(salon, line);
  const [ids, setIds] = useState<string[]>(() => chosenOf(salon, first.length || salon.services.length !== 1 ? first : [salon.services[0].id]).slice(0, MAX_WALK_IN_SERVICES).map((s) => s.id));
  const [staffId, setStaffId] = useState<string | null>(null);
  const [name, setName] = useState(user?.displayName?.trim() ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [sheet, setSheet] = useState<'what' | 'who' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const staff = useStaff(ids.length ? `salons/${salon.id}/booking/staff?serviceIds=${ids.join(',')}` : null);
  useEffect(() => { if (staffId && staff.length && !staff.some((p) => p.id === staffId)) setStaffId(null); }, [staff, staffId]);
  useEffect(() => { if (user?.phone) setPhone((now) => now || user.phone!); if (user?.displayName) setName((now) => now || user.displayName!.trim()); }, [user?.phone, user?.displayName]);
  const chosen = chosenOf(salon, ids);
  const bill = billOf(salon, chosen, new Date());
  const barber = staff.find((p) => p.id === staffId);

  if (loaded && inLine(ticket)) {
    const here = ticket.entry.salonId === salon.id;
    return (
      <Frame>
        <Bar title={salon.name} onBack={back} />
        <View style={{ padding: SIDE }}>
          <Quiet title={here ? say('You are already in this line', 'आप पहले से इस लाइन में हैं') : say('You are already in a line', 'आप पहले से एक लाइन में हैं')} text={here ? say(`Token ${ticket.entry.tokenNumber}`, `टोकन ${ticket.entry.tokenNumber}`) : [other?.name, say('You can hold one place at a time.', 'एक समय में एक ही जगह ली जा सकती है।')].filter(Boolean).join('. ')} />
          <Go title={say('See my place', 'मेरी जगह देखें')} onPress={() => go(ticket.token ? `/account/live-queue?salon=${ticket.entry.salonId}` : '/account/live-queue', 'replace')} style={{ marginTop: 16 }} />
        </View>
      </Frame>
    );
  }

  const join = async () => {
    const cleanName = normalizeContactName(name);
    const cleanPhone = normalizeContactPhone(phone);
    if (guest && !ids.length) { setError(say('Choose a service first.', 'पहले सर्विस चुनें।')); setSheet('what'); return; }
    if (!cleanName) { setError(t.contactNameRequiredError); return; }
    if (!cleanPhone) { setError(t.contactPhoneInvalidError); return; }
    setBusy(true);
    setError(null);
    try {
      const made = await apiFetch<QueueEntryDetailDto & { guestAccessToken?: string }>(`salons/${salon.id}/queue/${guest ? 'guest-join' : SALON_QUEUE_PATHS.join}`, {
        method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: JSON.stringify({
          // One service keeps the original field (older servers); several use serviceIds.
          ...(ids.length === 1 ? { serviceId: ids[0] } : ids.length > 1 ? { serviceIds: ids } : {}),
          ...(staffId ? { preferredStaffId: staffId } : {}), contactName: cleanName, contactPhone: cleanPhone,
        }),
      });
      if (made.guestAccessToken) {
        await keepGuestTicket(salon.id, made.id, made.guestAccessToken);
        // Best effort: without the permission the ticket still works, it only cannot ring.
        void registerGuestQueuePushDevice(made.id, made.guestAccessToken);
      }
      go(made.guestAccessToken ? `/account/live-queue?salon=${salon.id}` : '/account/live-queue', 'replace');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.couldNotJoinQueue);
    } finally { setBusy(false); }
  };

  const service = { key: 'what', text: chosen.length ? summarizeServiceNames(chosen.map((s) => s.name)) : say('Choose a service', 'सर्विस चुनें'), label: say('Services. Change', 'सर्विस। बदलें'), onPress: () => setSheet('what') };
  const who = { key: 'who', text: barber?.displayName ?? mid('anyone', 'कोई भी'), label: say('Barber. Change', 'बार्बर। बदलें'), onPress: () => setSheet('who') };
  const pieces: Piece[] = hi ? [service, ...(staff.length ? ['\n', who, mid('', 'के साथ')] : []), mid('', '\n अभी')] : [service, ...(staff.length ? ['\n with', who] : []), '\n right now'];
  const open = m.kind === 'now' || m.kind === 'unknown';
  return (
    <Frame
      foot={open ? (
        <>
          {error ? <Wrong text={error} style={{ marginBottom: 12 }} /> : null}
          {chosen.length ? (
            <Row style={{ justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
              <T color={look.mut} style={{ flex: 1 }}>{say(`${bill.minutes} min. Pay at the salon`, `${bill.minutes} मिनट। पैसे सैलून पर दें`)}</T>
              <Row style={{ gap: 7 }}>{bill.offer ? <T size={16} color={look.mut} style={{ textDecorationLine: 'line-through' }}>{money(bill.full, salon)}</T> : null}<T size={21} weight={700}>{money(bill.total, salon)}</T></Row>
            </Row>
          ) : null}
          {guest && !chosen.length ? <Go title={say('Choose a service', 'सर्विस चुनें')} onPress={() => setSheet('what')} /> : <Go title={say('Join the line', 'लाइन में लगें')} busy={busy} onPress={() => void join()} />}
          {guest && chosen.length ? <Agree /> : null}
        </>
      ) : undefined}
    >
      <Bar title={salon.name} onBack={back} />
      <View style={{ paddingHorizontal: SIDE }}>
        <View style={{ marginTop: 20 }}><Sentence pieces={pieces} size={38} /></View>
        {open ? <T size={18} weight={600} color={look.go} style={{ marginTop: 14 }}>{m.kind === 'now' ? momentText(m, say) : line === undefined ? '…' : say('Open now', 'अभी खुला है')}{m.kind === 'now' && m.ahead > 0 ? `, ${m.ahead === 1 ? say('1 person in line', 'लाइन में 1 व्यक्ति') : say(`${m.ahead} people in line`, `लाइन में ${m.ahead} लोग`)}` : ''}</T> : (
          <Quiet style={{ marginTop: 20 }} title={say('The line is not open now', 'लाइन अभी खुली नहीं है')} text={momentText(m, say)} action={salon.bookingsPaused ? say('Back to the salon', 'सैलून पर वापस') : say('Book a time', 'समय बुक करें')} onPress={() => go(salon.bookingsPaused ? salonHref(salon) : flowHref('book', salon, { serviceId: ids.join(',') }), 'replace')} />
        )}
        {open ? (
          <View style={{ gap: 14, marginTop: 26 }}>
            <Field label={say('Your name', 'आपका नाम')} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" textContentType="name" maxLength={60} />
            <Field label={say('Your phone number', 'आपका फ़ोन नंबर')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={20} />
            <T size={15} color={look.mut}>{say('Only the salon sees this, to call you when it is your turn.', 'यह सिर्फ़ सैलून देखता है, ताकि बारी आने पर आपको बुला सके।')}</T>
            {bill.offer ? <T size={15} weight={600} color={look.go}>{say(`${bill.offer.title}: taken off your bill at the salon`, `${bill.offer.title}: सैलून पर बिल से घटेगा`)}{bill.offer.limit === 1 ? say(', once per customer', ', हर ग्राहक को एक बार') : ''}</T> : null}
          </View>
        ) : null}
      </View>
      <ServicesSheet open={sheet === 'what'} salon={salon} ids={ids} max={MAX_WALK_IN_SERVICES} onChange={(next) => { setIds(next); setError(null); }} onClose={() => setSheet(null)} />
      <StaffSheet open={sheet === 'who'} staff={staff} now={staffId} onPick={setStaffId} onClose={() => setSheet(null)} />
    </Frame>
  );
}

import type { QueueEntryDetailDto } from '@barbercue/shared';
import { ADVICE_WITHIN_KM, leaveIn, travelMinutes } from './moment';
import type { Say } from './say';

/** What to do now, in a few words. The way to the salon is an estimate and is called one. */
export function advice(entry: Pick<QueueEntryDetailDto, 'status' | 'position' | 'estimatedWaitMinutes' | 'turnApproaching' | 'arrivedAt' | 'customerArrivalResponse'>, km: number | null, name: string | null, say: Say): { title: string; text: string } {
  const ahead = Math.max(0, (entry.position ?? 1) - 1);
  const at = name ?? say('The salon', 'सैलून');
  if (entry.status === 'CALLED') return { title: say('It is your turn', 'आपकी बारी आ गई'), text: say(`Go in now. ${at} is waiting for you.`, `अभी अंदर जाएँ। ${at} आपका इंतज़ार कर रहा है।`) };
  if (entry.status === 'IN_SERVICE') return { title: say('Enjoy your visit', 'आराम से बैठिए'), text: at };
  if (entry.status !== 'WAITING') return { title: say('This visit is over', 'यह विज़िट पूरी हुई'), text: at };
  if (entry.arrivedAt || entry.customerArrivalResponse) return { title: ahead ? say('Almost there', 'बस थोड़ी देर') : say('You are next', 'अगली बारी आपकी'), text: say(`${at} knows you are here`, `${at} को पता है कि आप आ गए हैं`) };
  if (km !== null && km <= ADVICE_WITHIN_KM && entry.estimatedWaitMinutes !== null) {
    const way = travelMinutes(km);
    const left = leaveIn(entry.estimatedWaitMinutes, km);
    const far = say(`${at} is about ${way} minutes away`, `${at} करीब ${way} मिनट दूर है`);
    if (km < 0.12) return { title: ahead ? say('You are close by', 'आप पास ही हैं') : say('You are next', 'अगली बारी आपकी'), text: at };
    return left > 0 ? { title: say(`Leave in ${left} minute${left === 1 ? '' : 's'}`, `${left} मिनट में निकलें`), text: far } : { title: say('Time to go', 'अब निकलिए'), text: far };
  }
  if (!ahead) return { title: say('You are next', 'अगली बारी आपकी'), text: at };
  return { title: entry.turnApproaching ? say('Your turn is near', 'आपकी बारी पास है') : say(`You are number ${ahead + 1}`, `आप ${ahead + 1} नंबर पर हैं`), text: at };
}

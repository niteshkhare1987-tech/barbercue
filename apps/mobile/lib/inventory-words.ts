import { hiText } from './hi-text';
import { getCurrentLanguage } from './current-language';
import { readsHindi, type InventoryUnit } from '@barbercue/shared';
import { kindLabel, quantityText, unitShort, UNIT_OPTIONS } from './inventory-shared';
import { qtyText, wordFor } from './inventory-suite';

/**
 * Hindi for the stock panels that were first written in English only. `tx` looks a fixed sentence up
 * (an unknown one stays in English), `bi` is for sentences with numbers or names inside. Both read
 * the language when called, so call them while rendering.
 */
const HINDI: Record<string, string> = {
  // Shared
  'Already recorded': 'पहले से दर्ज', 'In stock': 'स्टॉक में', Verified: 'जाँचा हुआ', 'Waiting for FastQue review': 'FastQue की जाँच बाकी', 'looks like this barcode': 'इसी बारकोड जैसा',
  'Loading…': 'खुल रहा है…', 'Try again': 'फिर कोशिश करें', 'Saving…': 'सेव हो रहा है…', Save: 'सेव करें', 'Saved.': 'सेव हो गया।', Cancel: 'रद्द करें', Remove: 'हटाएँ',
  'Could not load this section.': 'यह हिस्सा नहीं खुला।', 'Out of stock': 'ख़त्म', Expired: 'एक्सपायर', Expiring: 'जल्द एक्सपायर',
  // Recipes
  'Service recipes': 'सेवा रेसिपी', 'Find a service': 'सेवा खोजें', 'Product type': 'सामान का प्रकार', 'Usual product (optional)': 'आम तौर पर लगने वाला उत्पाद (ज़रूरी नहीं)', 'Usual product': 'आम तौर पर लगने वाला उत्पाद',
  'None — barber chooses': 'कोई नहीं — कर्मचारी चुनेंगे', 'Take it off stock automatically when the service is completed': 'सेवा पूरी होते ही स्टॉक से अपने आप घटाएँ', '+ Add a product type': '+ सामान का प्रकार जोड़ें',
  'Each amount must be a number above 0.': 'हर मात्रा 0 से ज़्यादा होनी चाहिए।', 'Use each product category once per service.': 'एक सेवा में हर श्रेणी एक ही बार चुनें।', 'The recipe was not saved — try again.': 'रेसिपी सेव नहीं हुई — फिर कोशिश करें।',
  'This service is not offered at the moment.': 'यह सेवा अभी बंद है।', "No products set up. Barbers won't be asked which products they used for this service.": 'कोई सामान नहीं जोड़ा है। इस सेवा के लिए कर्मचारी से सामान नहीं पूछा जाएगा।',
  'Automatic deduction only happens when every line of this service has a usual product ticked. Otherwise the barber is asked.': 'स्टॉक अपने आप तभी घटेगा जब इस सेवा की हर लाइन में उत्पाद चुना हो। वरना कर्मचारी से पूछा जाएगा।',
  'Could not load recipes.': 'रेसिपी नहीं खुलीं।', 'This shop has no services yet.': 'इस दुकान में अभी कोई सेवा नहीं है।',
  'Say which products each service uses and how much. When a service is completed, the barber taps the products actually used and they are taken off stock.': 'बताएँ कि हर सेवा में कौन सा सामान और कितना लगता है। सेवा पूरी होने पर कर्मचारी इस्तेमाल किया हुआ सामान चुनेंगे और वह स्टॉक से घट जाएगा।',
  // Usage
  'Product usage': 'सामान का इस्तेमाल', 'Completed visits in the last 7 days.': 'पिछले 7 दिनों की पूरी हुई विज़िट।', Show: 'दिखाएँ', 'All visits': 'सभी विज़िट', 'Products not recorded': 'सामान दर्ज नहीं', 'Products recorded': 'सामान दर्ज है',
  'Nothing missing.': 'कुछ बाकी नहीं।', 'No completed visits in this period.': 'इस समय में कोई पूरी विज़िट नहीं।', 'Not recorded': 'दर्ज नहीं', 'No recipe': 'रेसिपी नहीं', Correct: 'सुधारें', Record: 'दर्ज करें',
  'Correct products used': 'इस्तेमाल सामान सुधारें', 'Why?': 'क्यों?', 'Why? e.g. wrong shade chosen': 'क्यों? जैसे ग़लत शेड चुना गया', 'Put stock back': 'स्टॉक वापस जोड़ें', 'Say briefly why (at least 3 characters).': 'छोटा सा कारण लिखें (कम से कम 3 अक्षर)।',
  'Stock put back. You can now record the right products.': 'स्टॉक वापस जुड़ गया। अब सही सामान दर्ज करें।', 'The correction was not saved — try again.': 'सुधार सेव नहीं हुआ — फिर कोशिश करें।',
  // Usage sheet
  'Products used': 'इस्तेमाल सामान', 'The products for this visit could not be loaded.': 'इस विज़िट का सामान नहीं खुला।', 'Something else': 'कुछ और', 'The service could not be completed — try again.': 'सेवा पूरी नहीं हुई — फिर कोशिश करें।',
  'Tap the products that were used.': 'इस्तेमाल हुआ सामान चुनें।', 'Amounts must be numbers above 0.': 'मात्रा 0 से ज़्यादा होनी चाहिए।', 'The products were not saved — try again.': 'सामान सेव नहीं हुआ — फिर कोशिश करें।',
  'Loading the products for this visit…': 'इस विज़िट का सामान खुल रहा है…', 'Complete without recording': 'बिना दर्ज किए पूरा करें', 'Tap each product you used. Change the amount if you used more or less.': 'जो सामान लगा उसे चुनें। ज़्यादा या कम लगा हो तो मात्रा बदलें।',
  'No products are set up for this service.': 'इस सेवा के लिए सामान नहीं जोड़ा है।', 'No product in stock for this. Add one under Inventory.': 'इसका कोई उत्पाद स्टॉक में नहीं। इन्वेंटरी में जोड़ें।', '+ Something else was used': '+ कुछ और भी लगा', 'Complete service': 'सेवा पूरी करें', 'Save and complete': 'सेव करके पूरा करें', 'Save products used': 'इस्तेमाल सामान सेव करें',
  // Predictions
  'Order now': 'अभी मँगाएँ', 'Order soon': 'जल्द मँगाएँ', OK: 'ठीक है', 'No prediction': 'अनुमान नहीं', 'Not enough data': 'पर्याप्त जानकारी नहीं', 'Low confidence': 'कम भरोसा', 'Medium confidence': 'मध्यम भरोसा', 'High confidence': 'ज़्यादा भरोसा',
  '↑ rising': '↑ बढ़ रहा', '↓ falling': '↓ घट रहा', '→ steady': '→ बराबर', 'Use whole days (an order must cover at least 1 day).': 'पूरे दिन लिखें (ऑर्डर कम से कम 1 दिन का हो)।', 'Saved. Predictions are updated.': 'सेव हो गया। अनुमान नए हो गए।', 'Not saved — try again.': 'सेव नहीं हुआ — फिर कोशिश करें।',
  Assumptions: 'अनुमान की सेटिंग', "Predictions use these. A supplier's own delivery time wins over the shop's default.": 'अनुमान इन्हीं से बनते हैं। सप्लायर का अपना डिलीवरी समय पहले माना जाता है।', 'Delivery takes (days)': 'डिलीवरी में दिन', 'Cushion (days)': 'अतिरिक्त दिन', 'Order covers (days)': 'ऑर्डर कितने दिन का',
  'Notify me when something needs reordering or is about to expire (checked once a day)': 'सामान मँगाना हो या एक्सपायर होने वाला हो तो बताएँ (दिन में एक बार जाँच)', 'Reorder notifications': 'मँगाने की सूचना', 'Could not load predictions.': 'अनुमान नहीं खुले।', 'No predictions.': 'अनुमान नहीं हैं।', 'Nothing new.': 'कुछ नया नहीं।',
  'Could not check now.': 'अभी जाँच नहीं हुई।', 'Could not dismiss.': 'नहीं हटा।', Predictions: 'अनुमान', 'Order within a week': 'एक हफ़्ते में मँगाएँ', 'Expiring stock at risk': 'एक्सपायर होने का जोखिम', 'Not enough data yet': 'अभी पर्याप्त जानकारी नहीं', 'Checking…': 'जाँच हो रही है…', 'Check for alerts now': 'अभी अलर्ट जाँचें',
  Alerts: 'अलर्ट', 'Each problem is raised once and clears itself when it is fixed.': 'हर समस्या एक बार दिखती है और ठीक होने पर अपने आप हट जाती है।', Reorder: 'फिर मँगाएँ', Products: 'उत्पाद', 'No products yet.': 'अभी कोई उत्पाद नहीं।',
  // Insights
  'No dashboard.': 'जानकारी नहीं है।', 'Stock today': 'आज का स्टॉक', 'Products in use': 'चालू उत्पाद', 'Low on stock': 'कम बचे', 'Expiring within 30 days': '30 दिन में एक्सपायर', 'Stock value (at cost)': 'स्टॉक की कीमत (लागत पर)', 'Record them': 'दर्ज करें', 'Products used (at cost)': 'इस्तेमाल सामान (लागत पर)',
  'What the stock used cost you, at the average cost when it was used.': 'इस्तेमाल के समय की औसत लागत पर सामान का ख़र्च।', 'Last 7 days': 'पिछले 7 दिन', 'Last 30 days': 'पिछले 30 दिन', Bought: 'ख़रीदा', 'Sold / used from the retail shelf': 'बिक्री शेल्फ़ से बेचा / इस्तेमाल', 'Damaged, expired or wasted': 'टूटा, एक्सपायर या बर्बाद',
  'Use by service (30 days)': 'सेवा के हिसाब से इस्तेमाल (30 दिन)', 'No products recorded for services yet. Set up service recipes; barbers then pick the products used when they complete a service.': 'अभी सेवाओं में सामान दर्ज नहीं है। सेवा रेसिपी बनाएँ; फिर सेवा पूरी करते समय कर्मचारी सामान चुनेंगे।',
  'Most used products (30 days)': 'सबसे ज़्यादा इस्तेमाल (30 दिन)', 'Nothing used yet.': 'अभी कुछ इस्तेमाल नहीं हुआ।', 'Expiring soon': 'जल्द एक्सपायर', 'Stock received with an expiry date in the next 30 days (or already past) that is still in stock.': 'स्टॉक में बचा सामान जो अगले 30 दिनों में एक्सपायर होगा या हो चुका है।',
  'Inventory analytics': 'इन्वेंटरी विश्लेषण', 'Could not prepare the CSV.': 'CSV नहीं बनी।', 'Consumption analytics': 'इस्तेमाल का विश्लेषण', 'Last 12 months': 'पिछले 12 महीने', 'Download CSV': 'CSV डाउनलोड करें', 'No analytics.': 'विश्लेषण नहीं है।', Used: 'इस्तेमाल', 'Damaged / expired / wasted': 'टूटा / एक्सपायर / बर्बाद', 'Stock now': 'अभी का स्टॉक',
  'By week (weeks start on Monday)': 'हफ़्ते के हिसाब से (सोमवार से)', 'By category': 'श्रेणी के हिसाब से', 'By product': 'उत्पाद के हिसाब से',
  // Scanner
  'Used on services': 'सेवाओं में इस्तेमाल', 'Sold to customers': 'ग्राहकों को बिक्री', 'Used and sold': 'इस्तेमाल और बिक्री', Both: 'दोनों', 'Could not look that barcode up. Check your connection and try again.': 'बारकोड नहीं मिला। इंटरनेट देखकर फिर कोशिश करें।', 'Camera permission was not given. Type the barcode instead.': 'कैमरे की अनुमति नहीं मिली। बारकोड टाइप करें।',
  'Scan a product': 'उत्पाद स्कैन करें', 'Scan the barcode on the pack with the camera, or type it (a Bluetooth scanner types it for you), to find it in the FastQue product catalog. Then add the stock you received.': 'पैक का बारकोड कैमरे से स्कैन करें या टाइप करें (ब्लूटूथ स्कैनर ख़ुद टाइप कर देता है)। FastQue कैटलॉग में उत्पाद मिलने पर आया हुआ स्टॉक जोड़ें।', 'Scan with camera': 'कैमरे से स्कैन करें', Barcode: 'बारकोड',
  'Or type the barcode, e.g. 8901234567890': 'या बारकोड टाइप करें, जैसे 8901234567890', 'Looking up…': 'खोज रहे हैं…', 'Look up': 'खोजें', 'Point the camera at the barcode. Nothing is saved or uploaded.': 'कैमरा बारकोड पर रखें। कुछ भी सेव या अपलोड नहीं होता।', 'Close camera': 'कैमरा बंद करें', 'Not in your stock yet.': 'अभी आपके स्टॉक में नहीं।',
  'The barcode was not linked — try again.': 'बारकोड नहीं जुड़ा — फिर कोशिश करें।', 'Already in your Products?': 'क्या यह पहले से आपके उत्पादों में है?', 'If you added this product by hand before, link the barcode to it. Its stock and history stay as they are, and scans will find it.': 'अगर यह उत्पाद पहले हाथ से जोड़ा था तो बारकोड उससे जोड़ें। स्टॉक और इतिहास वैसे ही रहेंगे और स्कैन से मिल जाएगा।', 'Linking…': 'जोड़ रहे हैं…', 'Link barcode': 'बारकोड जोड़ें',
  'Enter the product name you use in your shop.': 'अपनी दुकान में उत्पाद का नाम लिखें।', 'Enter how many you received.': 'कितना आया, लिखें।', 'Enter the price you paid for one unit.': 'एक यूनिट की ख़रीद कीमत लिखें।', 'Prices and the reorder level must be numbers.': 'कीमत और रीऑर्डर स्तर अंकों में लिखें।', 'Enter the expiry date as YYYY-MM-DD.': 'एक्सपायरी तारीख़ YYYY-MM-DD में लिखें।',
  'The stock was not added. Nothing changed — try again.': 'स्टॉक नहीं जुड़ा। कुछ नहीं बदला — फिर कोशिश करें।', 'Add stock': 'स्टॉक जोड़ें', 'Stock goes up as a recorded entry in your stock history.': 'यह स्टॉक इतिहास में दर्ज होकर जुड़ेगा।', 'Product name in your shop': 'आपकी दुकान में उत्पाद का नाम', 'Counted in': 'किसमें गिनें', 'Selling price (₹, optional)': 'बेचने की कीमत (₹, ज़रूरी नहीं)', 'Supplier (optional)': 'सप्लायर (ज़रूरी नहीं)', 'No supplier': 'सप्लायर नहीं',
  'Batch number (optional)': 'बैच नंबर (ज़रूरी नहीं)', 'Expiry date YYYY-MM-DD (optional)': 'एक्सपायरी तारीख़ YYYY-MM-DD (ज़रूरी नहीं)', 'Storage place (optional)': 'रखने की जगह (ज़रूरी नहीं)', 'Warn me at or below (optional)': 'इतना बचने पर बताएँ (ज़रूरी नहीं)', 'Adding…': 'जोड़ रहे हैं…', 'Enter how much to write off.': 'कितना हटाना है, लिखें।', 'Nothing was written off — try again.': 'कुछ नहीं हटा — फिर कोशिश करें।',
  'Write off stock': 'ख़राब स्टॉक हटाएँ', 'Note (optional)': 'नोट (ज़रूरी नहीं)', 'Write off': 'हटाएँ', 'The photo was not uploaded.': 'फ़ोटो अपलोड नहीं हुई।', 'Enter the product name.': 'उत्पाद का नाम लिखें।', 'Pack size and MRP must be numbers above 0.': 'पैक साइज़ और MRP 0 से ज़्यादा होने चाहिए।', 'The product was not saved — try again.': 'उत्पाद सेव नहीं हुआ — फिर कोशिश करें।',
  'New product': 'नया उत्पाद', 'Product name': 'उत्पाद का नाम', 'Brand (optional)': 'ब्रांड (ज़रूरी नहीं)', 'Category (optional)': 'श्रेणी (ज़रूरी नहीं)', 'Pack size (optional)': 'पैक साइज़ (ज़रूरी नहीं)', 'No pack unit': 'पैक यूनिट नहीं', 'Link to one of your products (optional)': 'अपने किसी उत्पाद से जोड़ें (ज़रूरी नहीं)', 'Save product': 'उत्पाद सेव करें',
};

const inHindi = () => readsHindi(getCurrentLanguage());
export const bi = (en: string, hi: string): string => (inHindi() ? hiText(hi) : en);
export const tx = (en: string): string => (HINDI[en] ? bi(en, HINDI[en]) : en);
/** Amounts, units and kinds of change in the reader's language; English stays exactly as it was. */
export const amount = (value: string, unit: string): string => (inHindi() ? qtyText(value, unit, null, true) : quantityText(value, unit));
export const unitWord = (unit: string): string => (inHindi() ? wordFor(unit, true) : unitShort(unit));
export const unitChoice = (unit: InventoryUnit): string => (inHindi() ? wordFor(unit, true) : UNIT_OPTIONS.find((u) => u.value === unit)?.label ?? unit);
export const kindWord = (kind: string): string => (inHindi() ? wordFor(kind, true) : kindLabel(kind));

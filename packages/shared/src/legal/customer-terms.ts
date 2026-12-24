import { LEGAL_VERSION, type LegalDocument } from './meta';

/** What a customer accepts when making or using an account. */
export const CUSTOMER_TERMS: LegalDocument = {
  path: '/terms',
  updated: LEGAL_VERSION.CUSTOMER_TERMS,
  title: ['Terms for Customers', 'ग्राहकों के नियम और शर्तें'],
  lead: [
    'These terms apply when you use the FastQue website or app to find a shop, book a visit, join a live line or use any other feature. FastQue is run by FastQue Digital Technology Private Limited ("FastQue").',
    'जब आप दुकान खोजने, बुकिंग करने, लाइव लाइन में लगने या किसी और सुविधा के लिए FastQue की वेबसाइट या ऐप इस्तेमाल करते हैं, तो ये शर्तें लागू होती हैं। FastQue को FastQue Digital Technology Private Limited ("FastQue") चलाती है।',
  ],
  short: [
    ['FastQue helps you find and book a shop. The shop gives the service, not FastQue.', 'FastQue दुकान खोजने और बुक करने में मदद करता है। सर्विस दुकान देती है, FastQue नहीं।'],
    ['Price, quality, timing, safety and refund of a service are the shop\'s responsibility.', 'सर्विस की कीमत, गुणवत्ता, समय, सुरक्षा और रिफ़ंड की ज़िम्मेदारी दुकान की है।'],
    ['Waiting times and distances are estimates and can change.', 'इंतज़ार का समय और दूरी अनुमान हैं और बदल सकते हैं।'],
    ['Come on time, or cancel early so that someone else can have your place.', 'समय पर आएँ, या पहले ही रद्द कर दें ताकि आपकी जगह किसी और को मिल सके।'],
    ['Write honest reviews and treat shop staff with respect.', 'सच्चे रिव्यू लिखें और दुकान के स्टाफ़ से इज़्ज़त से पेश आएँ।'],
    ['If something goes wrong, tell the shop, and tell us. Your rights under consumer law always stay with you.', 'कुछ ग़लत हो तो दुकान को बताएँ और हमें भी बताएँ। उपभोक्ता कानून के आपके अधिकार हमेशा आपके पास रहते हैं।'],
  ],
  sections: [
    {
      id: 'agreement',
      title: ['This agreement', 'यह समझौता'],
      body: [
        ['By ticking the box and continuing, or by booking or joining a line without an account, you accept these terms. This is an electronic contract under the Information Technology Act, 2000. FastQue keeps a record of the version you accepted and when.', 'बॉक्स पर टिक करके आगे बढ़ने, या बिना खाते के बुकिंग करने या लाइन में लगने का मतलब है कि आप ये शर्तें मान रहे हैं। यह सूचना प्रौद्योगिकी अधिनियम, 2000 के तहत एक इलेक्ट्रॉनिक समझौता है। FastQue यह रिकॉर्ड रखता है कि आपने कौन सा संस्करण कब माना।'],
        ['You must be 18 or older to have an account. A parent or guardian can book for a child and is then responsible for the visit.', 'खाता रखने के लिए आपकी उम्र 18 साल या ज़्यादा होनी चाहिए। माता-पिता या अभिभावक बच्चे के लिए बुकिंग कर सकते हैं और तब विज़िट की ज़िम्मेदारी उनकी होती है।'],
      ],
    },
    {
      id: 'platform',
      title: ['What FastQue does', 'FastQue क्या करता है'],
      body: [
        ['FastQue is a technology platform. It shows information given by shops and passes your booking or place in the line to the shop you choose. When the shop accepts you, the contract for the service is between you and that shop.', 'FastQue एक तकनीकी प्लेटफ़ॉर्म है। यह दुकानों की दी हुई जानकारी दिखाता है और आपकी बुकिंग या लाइन की जगह आपकी चुनी हुई दुकान तक पहुँचाता है। दुकान के मानने पर सर्विस का समझौता आपके और उस दुकान के बीच होता है।'],
        ['Shops are independent businesses. Their owners and staff do not work for FastQue. FastQue does not give the services and does not guarantee them.', 'दुकानें स्वतंत्र व्यवसाय हैं। उनके मालिक और स्टाफ़ FastQue के लिए काम नहीं करते। सर्विस FastQue नहीं देता और उसकी गारंटी भी नहीं देता।'],
      ],
    },
    {
      id: 'account',
      title: ['Your account', 'आपका खाता'],
      body: [
        { list: [
          ['Give your real name and a phone number or email that is yours.', 'अपना असली नाम और अपना ही फ़ोन नंबर या ईमेल दें।'],
          ['Never share a one-time code or password. FastQue never calls to ask for it.', 'एक बार वाला कोड या पासवर्ड कभी न बताएँ। FastQue इसे पूछने के लिए कभी फ़ोन नहीं करता।'],
          ['Tell us at once if someone else uses your account.', 'कोई और आपका खाता इस्तेमाल करे तो हमें तुरंत बताएँ।'],
          ['You can delete your account at any time from the app or the website.', 'आप ऐप या वेबसाइट से अपना खाता कभी भी हटा सकते हैं।'],
        ] },
      ],
    },
    {
      id: 'booking',
      title: ['Booking and the live line', 'बुकिंग और लाइव लाइन'],
      body: [
        { list: [
          ['Your booking is confirmed when FastQue shows it as confirmed. A shop may still have to change or cancel it.', 'जब FastQue बुकिंग को पक्का दिखाए, तब वह पक्की है। फिर भी दुकान को उसे बदलना या रद्द करना पड़ सकता है।'],
          ['The time in a live line is an estimate. It changes with the people before you and the time their service takes.', 'लाइव लाइन का समय अनुमान है। यह आपसे पहले के लोगों और उनकी सर्विस में लगने वाले समय से बदलता है।'],
          ['Arrive before your time or turn. If you are late or do not answer the call, the shop may serve the next person or end your booking.', 'अपने समय या बारी से पहले पहुँचें। देर होने या बुलाने पर जवाब न देने पर दुकान अगले व्यक्ति को सर्विस दे सकती है या आपकी बुकिंग ख़त्म कर सकती है।'],
          ['Book only what you intend to use. Do not make false or repeated bookings.', 'वही बुक करें जो आपको सच में चाहिए। झूठी या बार-बार बुकिंग न करें।'],
        ] },
      ],
    },
    {
      id: 'shop-responsibility',
      title: ['If the shop is late, refuses or does poor work', 'दुकान देर करे, मना करे या काम ख़राब करे'],
      body: [
        ['The shop is responsible for giving you the service at the agreed time, price and quality, and for the behaviour, safety and hygiene of its staff. If it does not, you can ask the shop for a new time, for the work to be done again, or for your money back.', 'तय समय, कीमत और गुणवत्ता में सर्विस देने की, और अपने स्टाफ़ के बर्ताव, सुरक्षा और साफ़-सफ़ाई की ज़िम्मेदारी दुकान की है। ऐसा न हो तो आप दुकान से नया समय, दोबारा काम या अपने पैसे वापस माँग सकते हैं।'],
        ['FastQue is not the provider of the service and is not responsible for the shop\'s delay, refusal, cancellation, quality, injury or loss. Tell us as well: we record your complaint, send it to the shop, give you the shop\'s contact details and may act against the shop on FastQue.', 'सर्विस FastQue नहीं देता, इसलिए दुकान की देरी, मना करने, रद्द करने, काम की गुणवत्ता, चोट या नुकसान के लिए FastQue ज़िम्मेदार नहीं है। हमें भी बताएँ: हम आपकी शिकायत दर्ज करते हैं, दुकान को भेजते हैं, आपको दुकान का संपर्क देते हैं और FastQue पर उस दुकान के ख़िलाफ़ कार्रवाई कर सकते हैं।'],
      ],
    },
    {
      id: 'prices',
      title: ['Prices and offers', 'कीमत और ऑफ़र'],
      body: [
        ['Shops set their own prices, offers and offer limits. Check the price and what is included with the shop before the service starts. An extra service is charged only if you agree to it.', 'कीमत, ऑफ़र और ऑफ़र की सीमा दुकानें ख़ुद तय करती हैं। सर्विस शुरू होने से पहले दुकान से कीमत और उसमें क्या-क्या शामिल है, यह पक्का कर लें। अतिरिक्त सर्विस के पैसे तभी लगते हैं जब आप उसके लिए हाँ कहें।'],
      ],
    },
    {
      id: 'payment',
      title: ['Payment, cancellation and refund', 'भुगतान, रद्द करना और रिफ़ंड'],
      body: [
        ['You usually pay the shop directly, in cash or by UPI. That money does not come to FastQue, so a refund of it comes from the shop. Check the name on the screen before you pay by UPI.', 'आप आम तौर पर सीधे दुकान को नकद या UPI से भुगतान करते हैं। वह पैसा FastQue के पास नहीं आता, इसलिए उसका रिफ़ंड दुकान देती है। UPI से भुगतान करने से पहले स्क्रीन पर दिख रहा नाम जाँच लें।'],
        ['You can cancel in FastQue. A shop may set a charge for a late cancellation or a missed visit; if it does, you see it before you book. The full rules are in the Cancellation and Refund Policy.', 'आप FastQue में बुकिंग रद्द कर सकते हैं। दुकान देर से रद्द करने या विज़िट छूटने का शुल्क रख सकती है; ऐसा हो तो वह आपको बुकिंग से पहले दिखता है। पूरे नियम रद्द और रिफ़ंड नीति में हैं।'],
      ],
    },
    {
      id: 'health',
      title: ['Your health and safety', 'आपकी सेहत और सुरक्षा'],
      body: [
        ['Tell the shop about allergies, skin problems, pregnancy, medicines or an illness before the service. Ask for a patch test for colour and chemical products. FastQue does not give medical advice.', 'सर्विस से पहले दुकान को एलर्जी, त्वचा की समस्या, गर्भावस्था, दवाइयों या बीमारी के बारे में बताएँ। कलर और केमिकल वाले प्रोडक्ट के लिए पैच टेस्ट माँगें। FastQue चिकित्सा सलाह नहीं देता।'],
      ],
    },
    {
      id: 'home-services',
      title: ['Home services, products and jobs', 'होम सर्विस, प्रोडक्ट और नौकरी'],
      body: [
        { list: [
          ['Home services: the shop or professional you book is responsible for the visit. Give a correct address, keep valuables safe and have an adult at home.', 'होम सर्विस: विज़िट की ज़िम्मेदारी उस दुकान या प्रोफ़ेशनल की है जिसे आपने बुक किया। सही पता दें, क़ीमती सामान संभालकर रखें और घर पर कोई बड़ा मौजूद रहे।'],
          ['Products: the seller named on the product is responsible for quality, delivery, return and refund.', 'प्रोडक्ट: गुणवत्ता, डिलीवरी, वापसी और रिफ़ंड की ज़िम्मेदारी प्रोडक्ट पर लिखे विक्रेता की है।'],
          ['Jobs: the employer decides on hiring and pay. Never pay anyone for a job on FastQue, and tell us if someone asks.', 'नौकरी: काम पर रखने और वेतन का फ़ैसला नियोक्ता करता है। FastQue पर नौकरी के लिए किसी को पैसे न दें, और कोई माँगे तो हमें बताएँ।'],
        ] },
      ],
    },
    {
      id: 'ai',
      title: ['Style pictures and other AI results', 'स्टाइल की तस्वीरें और AI के दूसरे नतीजे'],
      body: [
        ['A style picture made from your photo is created by a computer. It shows an idea, not a promise of how your hair will look. Use only your own photo, or one you have permission to use. Never make a picture that is false, insulting or indecent about someone.', 'आपकी फ़ोटो से बनी स्टाइल की तस्वीर कंप्यूटर बनाता है। वह एक अंदाज़ा दिखाती है, यह वादा नहीं कि आपके बाल वैसे ही दिखेंगे। सिर्फ़ अपनी फ़ोटो इस्तेमाल करें, या वह जिसकी आपको अनुमति हो। किसी के बारे में झूठी, अपमानजनक या अश्लील तस्वीर कभी न बनाएँ।'],
      ],
    },
    {
      id: 'reviews',
      title: ['Reviews, messages and photos', 'रिव्यू, संदेश और फ़ोटो'],
      body: [
        ['Write only about a visit you really had. You allow FastQue and the shop to show your review and photos. The Content and Review Policy explains what is not allowed and how to report something.', 'सिर्फ़ उसी विज़िट के बारे में लिखें जो सच में हुई हो। आप FastQue और दुकान को अपना रिव्यू और फ़ोटो दिखाने की अनुमति देते हैं। क्या मना है और शिकायत कैसे करें, यह कंटेंट और रिव्यू नीति में लिखा है।'],
      ],
    },
    {
      id: 'misuse',
      title: ['What you must not do', 'जो आपको नहीं करना है'],
      body: [
        { list: [
          ['harass, threaten or discriminate against shop staff or other customers;', 'दुकान के स्टाफ़ या दूसरे ग्राहकों को परेशान करना, धमकाना या उनसे भेदभाव करना;'],
          ['use a false name or someone else\'s number, or misuse offers;', 'झूठा नाम या किसी और का नंबर इस्तेमाल करना, या ऑफ़र का ग़लत फ़ायदा उठाना;'],
          ['copy data from FastQue, attack it or use it for anything unlawful.', 'FastQue से डेटा कॉपी करना, उस पर हमला करना या उसे किसी ग़ैर-कानूनी काम में लगाना।'],
        ] },
        ['We may stop an account that does this. Where possible we tell you the reason first, and you can object.', 'ऐसा करने वाला खाता हम रोक सकते हैं। जहाँ संभव हो, पहले कारण बताते हैं, और आप आपत्ति कर सकते हैं।'],
      ],
    },
    {
      id: 'liability',
      title: ['Limits of FastQue\'s responsibility', 'FastQue की ज़िम्मेदारी की सीमा'],
      body: [
        ['We work to keep FastQue correct and available, but it can have errors or be interrupted. Information about shops comes from the shops.', 'हम FastQue को सही और चालू रखने की कोशिश करते हैं, फिर भी इसमें ग़लती या रुकावट हो सकती है। दुकानों की जानकारी दुकानें देती हैं।'],
        ['As far as the law allows, FastQue is not responsible for loss caused by a shop, its staff, another user or an event nobody can control, and not for indirect loss.', 'जहाँ तक कानून अनुमति देता है, FastQue किसी दुकान, उसके स्टाफ़, दूसरे इस्तेमाल करने वाले या बस से बाहर की घटना से हुए नुकसान के लिए, और अप्रत्यक्ष नुकसान के लिए ज़िम्मेदार नहीं है।'],
        ['Nothing here takes away your rights under the Consumer Protection Act, 2019 or any other law, or a responsibility of FastQue that the law does not allow to be removed.', 'यहाँ लिखी कोई बात उपभोक्ता संरक्षण अधिनियम, 2019 या किसी और कानून के आपके अधिकार नहीं छीनती, और न FastQue की ऐसी ज़िम्मेदारी हटाती है जिसे हटाने की कानून अनुमति नहीं देता।'],
      ],
    },
    {
      id: 'complaints',
      title: ['Complaints', 'शिकायत'],
      body: [
        ['Write to support@fastque.com or use "Report a problem". The Grievance page explains the steps and the time limits. You can also call the National Consumer Helpline on 1915 or go to a consumer commission.', 'support@fastque.com पर लिखें या "Report a problem" का इस्तेमाल करें। पूरा तरीक़ा और समय सीमा शिकायत पेज पर है। आप राष्ट्रीय उपभोक्ता हेल्पलाइन 1915 पर फ़ोन भी कर सकते हैं या उपभोक्ता आयोग जा सकते हैं।'],
      ],
    },
    {
      id: 'law',
      title: ['Law, changes and language', 'कानून, बदलाव और भाषा'],
      body: [
        ['Indian law applies. We first try to settle a dispute by talking. The courts at the place of FastQue\'s registered office decide, but you can always use the consumer commission where you live.', 'भारतीय कानून लागू है। हम पहले बातचीत से विवाद सुलझाने की कोशिश करते हैं। फ़ैसला उस जगह की अदालतें करती हैं जहाँ FastQue का रजिस्टर्ड ऑफ़िस है, पर आप हमेशा अपने इलाक़े के उपभोक्ता आयोग जा सकते हैं।'],
        ['When these terms change in an important way, we show them to you again and ask you to accept them. The Privacy Policy is a separate notice about your data. The English text applies if a translation differs.', 'इन शर्तों में कोई ज़रूरी बदलाव होने पर हम इन्हें फिर दिखाते हैं और आपकी सहमति माँगते हैं। प्राइवेसी पॉलिसी आपके डेटा के बारे में एक अलग सूचना है। अनुवाद में फ़र्क़ हो, तो अंग्रेज़ी वाला पाठ लागू होगा।'],
      ],
    },
  ],
};

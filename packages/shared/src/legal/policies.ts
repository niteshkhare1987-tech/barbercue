import type { LegalDocument, LegalText } from './meta';

const UPDATED = '2026-12-25';

export const REFUND_POLICY: LegalDocument = {
  path: '/cancellation-refund-policy',
  updated: UPDATED,
  title: ['Cancellation and Refund Policy', 'रद्द और रिफ़ंड नीति'],
  lead: ['How to cancel, when a charge can apply and who gives your money back.', 'बुकिंग कैसे रद्द करें, शुल्क कब लग सकता है और पैसे कौन लौटाता है।'],
  short: [],
  sections: [
    {
      id: 'customer-cancels',
      title: ['When you cancel', 'जब आप रद्द करें'],
      body: [
        ['You can cancel a booking from "My visits" or "My bookings", and leave a live line at any time before your service starts.', '"My visits" या "My bookings" से बुकिंग रद्द कर सकते हैं, और सर्विस शुरू होने से पहले कभी भी लाइव लाइन छोड़ सकते हैं।'],
        ['Each shop decides whether it has a charge for a late cancellation or a missed visit. If it has one, you see the amount and the free cancellation time before you book. If you see no charge, there is none.', 'देर से रद्द करने या विज़िट छूटने का शुल्क रखना है या नहीं, यह हर दुकान ख़ुद तय करती है। अगर शुल्क है, तो उसकी रकम और बिना शुल्क रद्द करने का समय आपको बुकिंग से पहले दिखता है। अगर कोई शुल्क नहीं दिखता, तो कोई शुल्क नहीं है।'],
      ],
    },
    {
      id: 'shop-cancels',
      title: ['When the shop cancels, is late or cannot serve you', 'जब दुकान रद्द करे, देर करे या सर्विस न दे पाए'],
      body: [
        ['You pay no cancellation charge. If you have already paid, the shop must give you a new time that suits you or return your money. The shop must also return your money, fully or in part, when the service was faulty or not as described.', 'आपको रद्द करने का कोई शुल्क नहीं देना है। अगर आप पहले ही भुगतान कर चुके हैं, तो दुकान को आपको सुविधाजनक नया समय देना होगा या पैसे लौटाने होंगे। सर्विस ख़राब हो या बताई गई बात से अलग हो, तब भी दुकान को पूरा या कुछ पैसा लौटाना होगा।'],
      ],
    },
    {
      id: 'who-refunds',
      title: ['Who returns the money', 'पैसे कौन लौटाता है'],
      body: [
        { list: [
          ['Paid to the shop in cash or by UPI: the shop has the money and returns it. FastQue never received it and cannot return it.', 'दुकान को नकद या UPI से भुगतान: पैसा दुकान के पास है और वही लौटाती है। वह FastQue के पास कभी आया ही नहीं, इसलिए FastQue उसे लौटा नहीं सकता।'],
          ['Paid online through FastQue, where that is offered: the refund goes back to the way you paid. If the booking or order could not be completed, or you paid twice, the extra amount is returned in full. Banks usually need 5 to 7 working days.', 'FastQue के ज़रिए ऑनलाइन भुगतान, जहाँ यह सुविधा हो: रिफ़ंड उसी तरीक़े से वापस जाता है जिससे आपने भुगतान किया। बुकिंग या ऑर्डर पूरा न हो पाए, या दो बार भुगतान हो जाए, तो अतिरिक्त रकम पूरी लौटाई जाती है। बैंक को आम तौर पर 5 से 7 कामकाजी दिन लगते हैं।'],
        ] },
      ],
    },
    {
      id: 'credits',
      title: ['FastQue Credits and offers', 'FastQue Credits और ऑफ़र'],
      body: [
        ['FastQue Credits are a promotion. They are not money and cannot be paid out in cash.', 'FastQue Credits एक प्रमोशन हैं। वे पैसे नहीं हैं और नकद में नहीं दिए जा सकते।'],
      ],
    },
    {
      id: 'help',
      title: ['If the shop does not return your money', 'अगर दुकान पैसे न लौटाए'],
      body: [
        ['Write to support@fastque.com with the shop name, date, amount and payment proof. We send your complaint to the shop and follow it up. The Grievance page explains the steps. You can also use your rights under the Consumer Protection Act, 2019.', 'दुकान का नाम, तारीख़, रकम और भुगतान का सबूत लिखकर support@fastque.com पर भेजें। हम आपकी शिकायत दुकान को भेजते हैं और उसका पीछा करते हैं। पूरा तरीक़ा शिकायत पेज पर है। उपभोक्ता संरक्षण अधिनियम, 2019 के अधिकार भी आपके पास हैं।'],
      ],
    },
  ],
};

export const DELIVERY_POLICY: LegalDocument = {
  path: '/shipping-policy',
  updated: UPDATED,
  title: ['Delivery Policy', 'डिलीवरी नीति'],
  lead: ['How services and products booked on FastQue reach you.', 'FastQue पर बुक की गई सर्विस और प्रोडक्ट आप तक कैसे पहुँचते हैं।'],
  short: [],
  sections: [
    {
      id: 'services',
      title: ['Services', 'सर्विस'],
      body: [
        ['A salon service is given at the shop, at the booked time or in your turn. A home service is given at the address you enter. Nothing is shipped.', 'सैलून की सर्विस दुकान पर, बुक किए गए समय पर या आपकी बारी आने पर दी जाती है। होम सर्विस आपके दिए पते पर दी जाती है। इनमें कुछ भी भेजा नहीं जाता।'],
      ],
    },
    {
      id: 'products',
      title: ['Products', 'प्रोडक्ट'],
      body: [
        { list: [
          ['A product ordered from a salon is collected from that salon. If the salon does not accept the order in time, the order ends.', 'सैलून से ऑर्डर किया गया प्रोडक्ट उसी सैलून से लेना होता है। सैलून समय पर ऑर्डर न माने, तो ऑर्डर ख़त्म हो जाता है।'],
          ['A product that is delivered to your home: the delivery areas, expected dates and any delivery charge are shown before you order.', 'घर पर डिलीवर होने वाला प्रोडक्ट: डिलीवरी के इलाक़े, संभावित तारीख़ और डिलीवरी शुल्क ऑर्डर से पहले दिखते हैं।'],
          ['You can return a product that is wrong, damaged, faulty, expired or not as described. The seller\'s return rules are shown with the product and cannot take this right away.', 'ग़लत, टूटा हुआ, ख़राब, तारीख़ निकला हुआ या बताई गई बात से अलग प्रोडक्ट आप लौटा सकते हैं। विक्रेता के वापसी के नियम प्रोडक्ट के साथ दिखते हैं और वे यह अधिकार नहीं छीन सकते।'],
        ] },
      ],
    },
  ],
};

export const CONTENT_POLICY: LegalDocument = {
  path: '/content-policy',
  updated: UPDATED,
  title: ['Content and Review Policy', 'कंटेंट और रिव्यू नीति'],
  lead: ['What may be written, shown or sent on FastQue. It applies to customers, shop owners and staff.', 'FastQue पर क्या लिखा, दिखाया या भेजा जा सकता है। यह ग्राहकों, दुकान मालिकों और स्टाफ़, सब पर लागू है।'],
  short: [],
  sections: [
    {
      id: 'reviews',
      title: ['Reviews', 'रिव्यू'],
      body: [
        { list: [
          ['Only a customer who had a visit through FastQue can review it.', 'सिर्फ़ वही ग्राहक रिव्यू दे सकता है जिसकी विज़िट FastQue से हुई हो।'],
          ['Say what really happened, good or bad. A shop cannot remove a review because it is negative. It can reply.', 'जो सच में हुआ वही लिखें, अच्छा हो या बुरा। दुकान किसी रिव्यू को सिर्फ़ इसलिए नहीं हटा सकती कि वह नकारात्मक है। वह जवाब दे सकती है।'],
          ['No false, bought or exchanged reviews, and no pressure or reward to change one.', 'झूठे, ख़रीदे हुए या अदला-बदली वाले रिव्यू नहीं, और रिव्यू बदलवाने के लिए दबाव या इनाम नहीं।'],
        ] },
      ],
    },
    {
      id: 'not-allowed',
      title: ['What is not allowed', 'क्या मना है'],
      body: [
        ['As required by the Information Technology rules, do not post or send anything that:', 'सूचना प्रौद्योगिकी नियमों के अनुसार ऐसी कोई चीज़ न डालें और न भेजें जो:'],
        { list: [
          ['belongs to someone else and is used without permission, or breaks a copyright or trademark;', 'किसी और की हो और बिना अनुमति इस्तेमाल हो, या कॉपीराइट या ट्रेडमार्क तोड़े;'],
          ['is obscene, sexual, or invades someone\'s privacy or body;', 'अश्लील या यौन हो, या किसी की निजता या शरीर का अपमान करे;'],
          ['harms a child;', 'बच्चे को नुकसान पहुँचाए;'],
          ['insults or harasses because of gender, religion, caste or race, or encourages hatred or violence;', 'जेंडर, धर्म, जाति या नस्ल की वजह से अपमान या परेशान करे, या नफ़रत या हिंसा भड़काए;'],
          ['is knowingly false or misleading, or pretends to be another person;', 'जानबूझकर झूठी या भ्रामक हो, या किसी और का रूप ले;'],
          ['threatens the security of India or public order;', 'भारत की सुरक्षा या सार्वजनिक व्यवस्था के लिए ख़तरा हो;'],
          ['contains a virus, promotes gambling or an unlawful product, or breaks any law.', 'वायरस रखे, जुए या ग़ैर-कानूनी प्रोडक्ट का प्रचार करे, या कोई भी कानून तोड़े।'],
        ] },
      ],
    },
    {
      id: 'ai',
      title: ['Pictures made by AI', 'AI से बनी तस्वीरें'],
      body: [
        ['FastQue tells you when a picture was made by AI. Do not remove that information, and do not show an AI picture as a real customer or real work. Never make or share a picture that puts a real person in a false or intimate scene.', 'तस्वीर AI ने बनाई हो तो FastQue यह बताता है। यह जानकारी न हटाएँ, और AI की तस्वीर को असली ग्राहक या असली काम बताकर न दिखाएँ। किसी असली व्यक्ति को झूठे या निजी दृश्य में दिखाने वाली तस्वीर कभी न बनाएँ और न बाँटें।'],
      ],
    },
    {
      id: 'report',
      title: ['How to report, and what we do', 'शिकायत कैसे करें और हम क्या करते हैं'],
      body: [
        ['Write to support@fastque.com with a link or a screenshot and say what is wrong. We look at every report. We can remove content, limit or close an account, and inform the authorities. An intimate picture of you shared without consent is handled first.', 'लिंक या स्क्रीनशॉट के साथ support@fastque.com पर लिखें कि क्या ग़लत है। हम हर शिकायत देखते हैं। हम कंटेंट हटा सकते हैं, खाता सीमित या बंद कर सकते हैं और अधिकारियों को सूचित कर सकते हैं। आपकी निजी तस्वीर बिना सहमति बाँटी गई हो, तो उसे सबसे पहले देखा जाता है।'],
        ['Where possible we tell the person whose content was removed, and they can ask us to look again.', 'जहाँ संभव हो, जिसका कंटेंट हटाया गया उसे हम बताते हैं, और वह हमसे दोबारा देखने को कह सकता है।'],
      ],
    },
  ],
};

export const RANKING_POLICY: LegalDocument = {
  path: '/how-salons-are-ranked',
  updated: UPDATED,
  title: ['How Salons Are Ordered', 'सैलून किस क्रम में दिखते हैं'],
  lead: ['What decides which shop you see first. The most important reason is named first.', 'कौन सी दुकान पहले दिखेगी, यह किससे तय होता है। सबसे ज़रूरी कारण पहले लिखा है।'],
  short: [],
  sections: [
    {
      id: 'order',
      title: ['The order you see', 'जो क्रम आपको दिखता है'],
      body: [
        { list: [
          ['Your own choice of filters: place, service, price, rating, open now and others. Shops that do not match are left out.', 'आपके चुने फ़िल्टर: जगह, सर्विस, कीमत, रेटिंग, अभी खुला है और दूसरे। जो दुकानें मेल नहीं खातीं, वे नहीं दिखतीं।'],
          ['Your own choice of sorting: distance, price, offers, waiting time, rating or number of reviews.', 'आपका चुना हुआ क्रम: दूरी, कीमत, ऑफ़र, इंतज़ार का समय, रेटिंग या रिव्यू की संख्या।'],
          ['If you share your location and choose nothing else, the nearest shop comes first on the website.', 'अगर आप लोकेशन बताएँ और कुछ और न चुनें, तो वेबसाइट पर सबसे पास की दुकान पहले आती है।'],
          ['If you do not share your location, the website lists shops by name from A to Z.', 'अगर आप लोकेशन न बताएँ, तो वेबसाइट दुकानों को नाम से, A से Z के क्रम में दिखाती है।'],
          ['In the app, the shop with the shortest expected wait comes first, and then the nearer one.', 'ऐप में सबसे कम अनुमानित इंतज़ार वाली दुकान पहले आती है, और फिर ज़्यादा पास वाली।'],
          ['In "Recommended shops", open shops come first, then the nearest, then the best rated.', '"Recommended shops" में पहले खुली दुकानें, फिर सबसे पास वाली, फिर सबसे अच्छी रेटिंग वाली आती हैं।'],
        ] },
      ],
    },
    {
      id: 'paid',
      title: ['No paid places', 'पैसे देकर जगह नहीं'],
      body: [
        ['Today no shop can pay FastQue for a higher place. If that ever changes, a paid place will be clearly marked as an advertisement.', 'आज कोई दुकान पैसे देकर FastQue पर ऊपर जगह नहीं ले सकती। अगर कभी यह बदला, तो पैसे देकर ली गई जगह पर साफ़ लिखा होगा कि वह विज्ञापन है।'],
      ],
    },
    {
      id: 'ratings',
      title: ['Ratings', 'रेटिंग'],
      body: [
        ['A rating is the average of the stars given by customers after their visit. A shop without reviews shows no rating.', 'रेटिंग ग्राहकों के विज़िट के बाद दिए गए स्टार का औसत है। जिस दुकान का कोई रिव्यू नहीं, उसकी रेटिंग नहीं दिखती।'],
      ],
    },
  ],
};

export const GRIEVANCE_POLICY: LegalDocument = {
  path: '/grievance',
  updated: UPDATED,
  title: ['Complaints and Grievances', 'शिकायत और समाधान'],
  lead: ['Tell us what went wrong. This page explains whom to write to, what happens next and how long it takes.', 'हमें बताएँ कि क्या ग़लत हुआ। यहाँ लिखा है कि किसे लिखें, आगे क्या होता है और कितना समय लगता है।'],
  short: [],
  sections: [
    {
      id: 'how',
      title: ['How to complain', 'शिकायत कैसे करें'],
      body: [
        { list: [
          ['Email support@fastque.com with the subject "Grievance", or use "Report a problem" when you are signed in.', 'विषय में "Grievance" लिखकर support@fastque.com पर ईमेल करें, या लॉगिन करके "Report a problem" का इस्तेमाल करें।'],
          ['Write your name, phone number, the shop, the date and what happened. Add pictures if they help.', 'अपना नाम, फ़ोन नंबर, दुकान, तारीख़ और क्या हुआ, यह लिखें। तस्वीरों से मदद मिले तो जोड़ें।'],
          ['Never send a password, one-time code, UPI PIN or card number.', 'पासवर्ड, एक बार वाला कोड, UPI PIN या कार्ड नंबर कभी न भेजें।'],
        ] },
      ],
    },
    {
      id: 'time',
      title: ['How long it takes', 'कितना समय लगता है'],
      body: [
        { list: [
          ['We confirm that we received your complaint within 24 hours.', 'शिकायत मिलने की पुष्टि हम 24 घंटे के भीतर करते हैं।'],
          ['Complaints about content, such as a false review or a picture: decided within 7 days. Intimate or false pictures of a person are handled at once.', 'कंटेंट की शिकायत, जैसे झूठा रिव्यू या तस्वीर: 7 दिन के भीतर फ़ैसला। किसी व्यक्ति की निजी या झूठी तस्वीर पर तुरंत काम होता है।'],
          ['Complaints about a shop, service, booking or payment: settled within one month.', 'दुकान, सर्विस, बुकिंग या भुगतान की शिकायत: एक महीने के भीतर समाधान।'],
          ['Questions about your personal data: answered within 30 days.', 'आपके निजी डेटा के सवाल: 30 दिन के भीतर जवाब।'],
        ] },
      ],
    },
    {
      id: 'shop',
      title: ['A complaint about a shop', 'किसी दुकान की शिकायत'],
      body: [
        ['Tell the shop first, because it gives the service and must put it right. If that does not help, tell us. We send the complaint to the shop, ask for its answer and give you its contact details. If the shop does not act fairly, we can limit or remove it from FastQue.', 'पहले दुकान को बताएँ, क्योंकि सर्विस वही देती है और सुधारना भी उसी को है। उससे बात न बने, तो हमें बताएँ। हम शिकायत दुकान को भेजते हैं, उसका जवाब माँगते हैं और आपको उसका संपर्क देते हैं। दुकान ठीक से काम न करे, तो हम उसे FastQue पर सीमित कर सकते हैं या हटा सकते हैं।'],
      ],
    },
    {
      id: 'further',
      title: ['If you are not satisfied', 'अगर आप संतुष्ट न हों'],
      body: [
        { list: [
          ['National Consumer Helpline: 1915 or consumerhelpline.gov.in.', 'राष्ट्रीय उपभोक्ता हेल्पलाइन: 1915 या consumerhelpline.gov.in।'],
          ['The consumer commission in your district, online at e-jagriti.gov.in.', 'आपके ज़िले का उपभोक्ता आयोग, ऑनलाइन e-jagriti.gov.in पर।'],
          ['Content complaints: the Grievance Appellate Committee at gac.gov.in, within 30 days of our answer.', 'कंटेंट की शिकायत: gac.gov.in पर शिकायत अपीलीय समिति, हमारे जवाब के 30 दिन के भीतर।'],
          ['Personal data: the Data Protection Board of India.', 'निजी डेटा: भारतीय डेटा संरक्षण बोर्ड।'],
          ['Cyber crime: 1930 or cybercrime.gov.in. Emergency: 112.', 'साइबर अपराध: 1930 या cybercrime.gov.in। आपातकाल: 112।'],
        ] },
      ],
    },
  ],
};

/** Everything a visitor can read, in the order of the "Terms and policies" page. */
export const LEGAL_INDEX: ReadonlyArray<{ path: string; title: LegalText; about: LegalText }> = [
  { path: '/terms', title: ['Terms for Customers', 'ग्राहकों के नियम और शर्तें'], about: ['What applies when you book, join a line or use FastQue.', 'बुकिंग करने, लाइन में लगने या FastQue इस्तेमाल करने पर क्या लागू होता है।'] },
  { path: '/business-terms', title: ['Terms for Shop Owners', 'दुकान मालिकों के नियम और शर्तें'], about: ['The agreement between FastQue and every shop.', 'FastQue और हर दुकान के बीच का समझौता।'] },
  { path: '/privacy-policy', title: ['Privacy Policy', 'प्राइवेसी पॉलिसी'], about: ['Which personal data FastQue uses, why, and your rights.', 'FastQue कौन सा निजी डेटा इस्तेमाल करता है, क्यों, और आपके अधिकार।'] },
  { path: '/cancellation-refund-policy', title: REFUND_POLICY.title, about: REFUND_POLICY.lead },
  { path: '/shipping-policy', title: DELIVERY_POLICY.title, about: DELIVERY_POLICY.lead },
  { path: '/content-policy', title: CONTENT_POLICY.title, about: ['What may be written, shown or sent on FastQue.', 'FastQue पर क्या लिखा, दिखाया या भेजा जा सकता है।'] },
  { path: '/how-salons-are-ranked', title: RANKING_POLICY.title, about: ['What decides which shop you see first.', 'कौन सी दुकान पहले दिखेगी, यह किससे तय होता है।'] },
  { path: '/grievance', title: GRIEVANCE_POLICY.title, about: ['Whom to write to and how long it takes.', 'किसे लिखें और कितना समय लगता है।'] },
  { path: '/account-deletion', title: ['Delete Your Account', 'खाता हटाएँ'], about: ['How to delete your account and what is removed.', 'खाता कैसे हटाएँ और क्या-क्या हटता है।'] },
];

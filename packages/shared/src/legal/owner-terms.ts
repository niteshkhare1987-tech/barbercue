import { LEGAL_VERSION, type LegalDocument } from './meta';

/** What a shop owner accepts before using the dashboard. */
export const OWNER_TERMS: LegalDocument = {
  path: '/business-terms',
  updated: LEGAL_VERSION.OWNER_TERMS,
  title: ['Terms for Shop Owners', 'दुकान मालिकों के नियम और शर्तें'],
  lead: [
    'This is the agreement between you, the owner of a salon or other business on FastQue, and FastQue Digital Technology Private Limited ("FastQue"). Please read it fully. It decides who is responsible for what.',
    'यह आपके (FastQue पर मौजूद सैलून या दूसरे व्यवसाय के मालिक) और FastQue Digital Technology Private Limited ("FastQue") के बीच का समझौता है। कृपया इसे पूरा पढ़ें। इससे तय होता है कि किस बात की ज़िम्मेदारी किसकी है।',
  ],
  short: [
    ['FastQue gives you software and brings customers. The service itself is yours.', 'FastQue आपको सॉफ़्टवेयर देता है और ग्राहक लाता है। सर्विस आपकी अपनी है।'],
    ['Once a booking or a place in the line is confirmed, you must serve the customer on time, at the price shown.', 'बुकिंग या लाइन में जगह पक्की होने पर ग्राहक को समय पर और दिखाई गई कीमत पर सर्विस देना आपकी ज़िम्मेदारी है।'],
    ['If you are late, refuse, cancel or do poor work, you answer to the customer: refund, complaint and any compensation are yours, not FastQue\'s.', 'देर हो, सर्विस से मना किया जाए, बुकिंग रद्द की जाए या काम ख़राब हो, तो ग्राहक को जवाब आप देंगे। रिफ़ंड, शिकायत और मुआवज़ा आपकी ज़िम्मेदारी है, FastQue की नहीं।'],
    ['Your prices, photos, offers, hours and licences must be true and valid.', 'आपकी कीमतें, फ़ोटो, ऑफ़र, समय और लाइसेंस सही और मान्य होने चाहिए।'],
    ['Your staff, safety, hygiene and taxes are your responsibility.', 'आपका स्टाफ़, सुरक्षा, साफ़-सफ़ाई और टैक्स आपकी ज़िम्मेदारी है।'],
    ['Use customer details only to serve them. Never sell them or send unwanted messages.', 'ग्राहक की जानकारी सिर्फ़ उसे सर्विस देने के लिए इस्तेमाल करें। उसे कभी न बेचें और अनचाहे संदेश न भेजें।'],
    ['If FastQue has to pay because of your service, staff or information, you will make good that loss.', 'आपकी सर्विस, स्टाफ़ या जानकारी की वजह से FastQue को कुछ चुकाना पड़े, तो वह नुकसान आप भरेंगे।'],
  ],
  sections: [
    {
      id: 'agreement',
      title: ['This agreement', 'यह समझौता'],
      body: [
        ['By ticking the box and continuing, you accept these terms for yourself and for every shop you run on FastQue. You confirm that you are 18 or older and that you own the business or are allowed to accept these terms for it.', 'बॉक्स पर टिक करके आगे बढ़ने का मतलब है कि आप ये शर्तें अपने लिए और FastQue पर अपनी हर दुकान के लिए मान रहे हैं। आप यह भी पुष्टि करते हैं कि आपकी उम्र 18 साल या ज़्यादा है और आप व्यवसाय के मालिक हैं या उसकी तरफ़ से ये शर्तें मानने का अधिकार रखते हैं।'],
        ['This is an electronic contract under the Information Technology Act, 2000 and the Indian Contract Act, 1872. It needs no paper signature. FastQue keeps a record of the version you accepted, the date and time, and the device and internet address used.', 'यह सूचना प्रौद्योगिकी अधिनियम, 2000 और भारतीय संविदा अधिनियम, 1872 के तहत एक इलेक्ट्रॉनिक समझौता है। इस पर काग़ज़ी हस्ताक्षर की ज़रूरत नहीं है। FastQue यह रिकॉर्ड रखता है कि आपने कौन सा संस्करण, किस तारीख़ और समय पर, किस डिवाइस और इंटरनेट पते से माना।'],
        ['If you do not agree, do not use the shop dashboard. You can ask FastQue to remove your shop.', 'अगर आप सहमत नहीं हैं, तो दुकान का डैशबोर्ड इस्तेमाल न करें। आप FastQue से अपनी दुकान हटाने को कह सकते हैं।'],
      ],
    },
    {
      id: 'platform',
      title: ['What FastQue is, and what it is not', 'FastQue क्या है और क्या नहीं'],
      body: [
        ['FastQue is a technology platform. It shows your shop to customers and gives you tools for bookings, the live line, staff, offers and records.', 'FastQue एक तकनीकी प्लेटफ़ॉर्म है। यह आपकी दुकान ग्राहकों को दिखाता है और बुकिंग, लाइव लाइन, स्टाफ़, ऑफ़र और रिकॉर्ड के लिए टूल देता है।'],
        ['The contract for every service or product is between you and the customer. FastQue is not a party to it.', 'हर सर्विस या प्रोडक्ट का समझौता आपके और ग्राहक के बीच होता है। FastQue उसका पक्ष नहीं है।'],
        ['FastQue is not your partner, employer, agent or insurer. It does not own, run or supervise your shop.', 'FastQue आपका साझेदार, नियोक्ता, एजेंट या बीमाकर्ता नहीं है। वह आपकी दुकान का मालिक नहीं है, उसे चलाता नहीं है और उसकी निगरानी नहीं करता।'],
        ['FastQue does not promise a certain number of customers, bookings or income.', 'FastQue ग्राहकों, बुकिंग या कमाई की किसी तय संख्या का वादा नहीं करता।'],
      ],
    },
    {
      id: 'information',
      title: ['Your promise: true information', 'आपका वादा: सही जानकारी'],
      body: [
        ['You promise that everything you or your staff put on FastQue is true, complete and up to date. It must match what the customer really gets. This includes:', 'आप वादा करते हैं कि आप या आपका स्टाफ़ FastQue पर जो भी डालेगा वह सही, पूरा और ताज़ा होगा। वह उसी से मेल खाना चाहिए जो ग्राहक को असल में मिलता है। इसमें शामिल है:'],
        { list: [
          ['shop name, address, map location, phone number and opening hours;', 'दुकान का नाम, पता, नक्शे पर जगह, फ़ोन नंबर और खुलने का समय;'],
          ['services, time needed, prices, taxes and offers;', 'सर्विस, लगने वाला समय, कीमत, टैक्स और ऑफ़र;'],
          ['photos, videos, descriptions and staff details;', 'फ़ोटो, वीडियो, विवरण और स्टाफ़ की जानकारी;'],
          ['GSTIN, MSME (Udyam) or other registration number, where you have one.', 'GSTIN, MSME (उद्यम) या दूसरा रजिस्ट्रेशन नंबर, अगर आपके पास है।'],
        ] },
        ['FastQue may show customers your business name, address, contact details and ratings, and may give them these details when they have a complaint, as the consumer rules require.', 'उपभोक्ता नियमों के अनुसार FastQue आपके व्यवसाय का नाम, पता, संपर्क और रेटिंग ग्राहकों को दिखा सकता है और शिकायत होने पर उन्हें यह जानकारी दे सकता है।'],
        ['Work done for you by FastQue\'s team, such as filling in your services or taking photos, is published on your behalf. Check it and correct it.', 'FastQue की टीम आपके लिए जो काम करे, जैसे सर्विस भरना या फ़ोटो लेना, वह आपकी तरफ़ से प्रकाशित होता है। उसे जाँचें और ग़लती हो तो ठीक करें।'],
      ],
    },
    {
      id: 'laws',
      title: ['Licences, laws and taxes', 'लाइसेंस, कानून और टैक्स'],
      body: [
        ['You must have every licence and registration your business needs and follow every law that applies to it. For example:', 'आपके व्यवसाय के लिए जो भी लाइसेंस और रजिस्ट्रेशन ज़रूरी हैं, वे आपके पास होने चाहिए और आपको हर लागू कानून मानना होगा। जैसे:'],
        { list: [
          ['your state\'s Shops and Establishments law and the local trade licence;', 'आपके राज्य का दुकान और प्रतिष्ठान कानून और स्थानीय ट्रेड लाइसेंस;'],
          ['GST and income tax, including correct bills;', 'GST और आयकर, सही बिल के साथ;'],
          ['labour laws, including the ban on child labour;', 'श्रम कानून, जिसमें बाल मज़दूरी पर रोक शामिल है;'],
          ['the Drugs and Cosmetics Act, 1940 for the products you use or sell;', 'आप जो प्रोडक्ट इस्तेमाल करते या बेचते हैं, उनके लिए औषधि और प्रसाधन सामग्री अधिनियम, 1940;'],
          ['the Consumer Protection Act, 2019 and the Consumer Protection (E-Commerce) Rules, 2020.', 'उपभोक्ता संरक्षण अधिनियम, 2019 और उपभोक्ता संरक्षण (ई-कॉमर्स) नियम, 2020।'],
        ] },
        ['Medical, skin or laser treatments may be offered only by people who are legally qualified to do them.', 'मेडिकल, त्वचा या लेज़र का इलाज सिर्फ़ वही लोग दे सकते हैं जो कानूनन इसके योग्य हैं।'],
      ],
    },
    {
      id: 'service',
      title: ['Bookings, the live line and service on time', 'बुकिंग, लाइव लाइन और समय पर सर्विस'],
      body: [
        ['A confirmed booking or place in the line is your promise to that customer. You agree to:', 'पक्की बुकिंग या लाइन में पक्की जगह उस ग्राहक से आपका वादा है। आप सहमत हैं कि आप:'],
        { list: [
          ['give the service at the booked time, or in the correct turn, at the price and quality shown;', 'बुक किए गए समय पर, या सही बारी पर, दिखाई गई कीमत और गुणवत्ता में सर्विस देंगे;'],
          ['keep your open hours, holidays, chairs, staff and live line correct, and close bookings when you cannot serve;', 'अपना समय, छुट्टियाँ, कुर्सियाँ, स्टाफ़ और लाइव लाइन सही रखेंगे, और सर्विस न दे पाने पर बुकिंग बंद करेंगे;'],
          ['tell the customer at once if you will be late or cannot serve;', 'देर होने या सर्विस न दे पाने पर ग्राहक को तुरंत बताएँगे;'],
          ['mark visits truthfully as done, cancelled or missed;', 'विज़िट को सच्चाई से पूरी, रद्द या छूटी हुई दर्ज करेंगे;'],
          ['never refuse or treat a customer worse because of religion, caste, sex, gender, disability, place of birth or similar reasons, or because they came through FastQue.', 'धर्म, जाति, लिंग, जेंडर, विकलांगता, जन्म स्थान या ऐसे किसी कारण से, या FastQue से आने की वजह से, किसी ग्राहक को मना नहीं करेंगे और न उससे बुरा बर्ताव करेंगे।'],
        ] },
      ],
    },
    {
      id: 'responsibility',
      title: ['If service is late, refused or poor', 'सर्विस में देर हो, मना किया जाए या काम ख़राब हो'],
      body: [
        ['You alone are responsible to the customer for your service. If the service is late, refused, cancelled by you, not as described, unsafe or badly done, then:', 'अपनी सर्विस के लिए ग्राहक के प्रति सिर्फ़ आप ज़िम्मेदार हैं। अगर सर्विस में देर हो, मना किया जाए, आप रद्द करें, बताई गई बात से अलग हो, असुरक्षित हो या ख़राब हो, तो:'],
        { list: [
          ['you must offer the customer a new time, do the work again, or give back the money, as the law and fairness require;', 'कानून और उचित बर्ताव के अनुसार आपको ग्राहक को नया समय देना होगा, काम दोबारा करना होगा या पैसे लौटाने होंगे;'],
          ['you must answer the complaint, and any claim, notice or case about it;', 'शिकायत का और उससे जुड़े किसी भी दावे, नोटिस या केस का जवाब आपको देना होगा;'],
          ['any refund, compensation, fine or cost for it is yours to pay.', 'उसका रिफ़ंड, मुआवज़ा, जुर्माना या ख़र्च आपको चुकाना होगा।'],
        ] },
        ['FastQue is not responsible for your delay, absence, refusal, mistake or behaviour, or that of your staff. You will not tell a customer that FastQue is responsible for it.', 'आपकी या आपके स्टाफ़ की देरी, ग़ैर-मौजूदगी, मना करने, ग़लती या बर्ताव के लिए FastQue ज़िम्मेदार नहीं है। आप ग्राहक से यह नहीं कहेंगे कि इसकी ज़िम्मेदारी FastQue की है।'],
      ],
    },
    {
      id: 'prices',
      title: ['Prices, offers and bills', 'कीमत, ऑफ़र और बिल'],
      body: [
        { list: [
          ['Show the full price, with all compulsory charges and taxes. Do not add a hidden charge or charge more because the customer used FastQue.', 'सभी ज़रूरी शुल्क और टैक्स के साथ पूरी कीमत दिखाएँ। छिपा हुआ शुल्क न जोड़ें और FastQue से आने की वजह से ज़्यादा पैसे न लें।'],
          ['Do an extra service only after the customer has agreed to it and its price.', 'अतिरिक्त सर्विस तभी करें जब ग्राहक उसके लिए और उसकी कीमत के लिए हाँ कह दे।'],
          ['Honour every offer you publish until its end date or its limit.', 'आप जो भी ऑफ़र दें, उसे उसकी आख़िरी तारीख़ या सीमा तक निभाएँ।'],
          ['When you announce a lower price, the old price you show must be the real one. From 1 January 2027 the rules define it as your lowest price in the 30 days before.', 'जब आप कम कीमत बताएँ, तो दिखाई गई पुरानी कीमत असली होनी चाहिए। 1 जनवरी 2027 से नियमों में इसका मतलब है पिछले 30 दिनों की आपकी सबसे कम कीमत।'],
          ['Give a proper bill when the customer asks for it or the law requires it.', 'ग्राहक माँगे या कानून कहे, तो सही बिल दें।'],
        ] },
      ],
    },
    {
      id: 'payments',
      title: ['Payments and refunds', 'भुगतान और रिफ़ंड'],
      body: [
        ['Customers usually pay you directly, in cash or to your own UPI. FastQue does not receive or hold that money and cannot refund it. Make sure your payment QR is your own and correct.', 'ग्राहक आम तौर पर सीधे आपको नकद या आपके UPI पर भुगतान करते हैं। वह पैसा FastQue के पास नहीं आता, इसलिए FastQue उसे लौटा नहीं सकता। ध्यान रखें कि आपका पेमेंट QR आपका अपना और सही हो।'],
        ['You must not refuse a refund when the service was not given, was given late, was faulty, or was not as described. The only exception is a delay caused by events nobody could control.', 'सर्विस न दी गई हो, देर से दी गई हो, ख़राब हो या बताई गई बात से अलग हो, तो आप रिफ़ंड से मना नहीं कर सकते। इसमें सिर्फ़ वह देरी अलग है जो किसी के बस से बाहर की घटना से हुई हो।'],
        ['If you use online payment through FastQue, its payment partner\'s rules also apply, and refunds or reversed payments for your service are taken from your money.', 'अगर आप FastQue के ज़रिए ऑनलाइन भुगतान लेते हैं, तो उसके पेमेंट पार्टनर के नियम भी लागू होंगे और आपकी सर्विस के रिफ़ंड या वापस हुए भुगतान आपके पैसे से काटे जाएँगे।'],
      ],
    },
    {
      id: 'cancellation',
      title: ['Cancellation and missed visits', 'बुकिंग रद्द होना और छूटी हुई विज़िट'],
      body: [
        ['You may charge for a late cancellation or a missed visit only if you set that charge in FastQue and the customer saw it before booking. You may not charge it when you cancelled, were late or could not serve.', 'देर से रद्द करने या विज़िट छूटने का शुल्क आप तभी ले सकते हैं जब आपने उसे FastQue में तय किया हो और ग्राहक ने उसे बुकिंग से पहले देखा हो। अगर आपने रद्द किया, आपको देर हुई या आप सर्विस नहीं दे पाए, तो यह शुल्क नहीं ले सकते।'],
        ['You decide whether to have such a charge and you are responsible for it being fair and lawful. Never mark a customer as absent when they came.', 'ऐसा शुल्क रखना है या नहीं, यह आप तय करते हैं और उसके उचित और कानूनी होने की ज़िम्मेदारी आपकी है। जो ग्राहक आया हो, उसे कभी ग़ैर-हाज़िर न दिखाएँ।'],
      ],
    },
    {
      id: 'staff',
      title: ['Your staff', 'आपका स्टाफ़'],
      body: [
        ['People who work in your shop are your employees or contractors, never FastQue\'s. Their pay, working hours, provident fund, insurance, training, behaviour and safety are your responsibility.', 'आपकी दुकान में काम करने वाले लोग आपके कर्मचारी या ठेकेदार हैं, FastQue के कभी नहीं। उनका वेतन, काम के घंटे, भविष्य निधि, बीमा, ट्रेनिंग, बर्ताव और सुरक्षा आपकी ज़िम्मेदारी है।'],
        ['Add a staff member\'s name, photo or phone number only with their permission. Remove their access on the day they leave. You are responsible for everything done with your shop\'s accounts.', 'स्टाफ़ का नाम, फ़ोटो या फ़ोन नंबर उनकी अनुमति से ही डालें। जिस दिन वे काम छोड़ें, उसी दिन उनका एक्सेस हटाएँ। आपकी दुकान के खातों से जो भी किया जाए, उसकी ज़िम्मेदारी आपकी है।'],
      ],
    },
    {
      id: 'safety',
      title: ['Safety, hygiene and respect', 'सुरक्षा, साफ़-सफ़ाई और सम्मान'],
      body: [
        { list: [
          ['Use clean tools, a new blade for each customer, and products that are genuine and not expired.', 'साफ़ औज़ार, हर ग्राहक के लिए नई ब्लेड, और असली प्रोडक्ट इस्तेमाल करें जिनकी तारीख़ न निकली हो।'],
          ['Ask about allergies and do a patch test where the product needs one.', 'एलर्जी के बारे में पूछें और जिस प्रोडक्ट में ज़रूरी हो, पहले पैच टेस्ट करें।'],
          ['Serve a child only with the consent of a parent or guardian.', 'बच्चे को सर्विस माता-पिता या अभिभावक की सहमति से ही दें।'],
          ['No harassment, no hidden cameras and no recording of customers without consent. Follow the law against sexual harassment at the workplace (2013).', 'किसी तरह का उत्पीड़न नहीं, छिपे कैमरे नहीं और बिना सहमति ग्राहक की रिकॉर्डिंग नहीं। कार्यस्थल पर यौन उत्पीड़न के ख़िलाफ़ कानून (2013) का पालन करें।'],
        ] },
        ['Any injury, allergy, infection, theft or loss at your shop, or during a home visit by your staff, is your responsibility. We advise you to have insurance.', 'आपकी दुकान में या आपके स्टाफ़ की होम विज़िट के दौरान हुई चोट, एलर्जी, संक्रमण, चोरी या नुकसान की ज़िम्मेदारी आपकी है। हमारी सलाह है कि आप बीमा करवाएँ।'],
      ],
    },
    {
      id: 'customer-data',
      title: ['Customer details', 'ग्राहकों की जानकारी'],
      body: [
        ['You receive customers\' names, phone numbers and visit details only to serve them. Under the Digital Personal Data Protection Act, 2023 you are responsible for how you and your staff use them. You agree to:', 'ग्राहकों के नाम, फ़ोन नंबर और विज़िट की जानकारी आपको सिर्फ़ सर्विस देने के लिए मिलती है। डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 के तहत आप और आपका स्टाफ़ इसका कैसे इस्तेमाल करता है, इसकी ज़िम्मेदारी आपकी है। आप सहमत हैं कि आप:'],
        { list: [
          ['keep them safe and never sell, share or publish them;', 'इसे सुरक्षित रखेंगे और कभी बेचेंगे, बाँटेंगे या प्रकाशित नहीं करेंगे;'],
          ['send advertising only to people who have agreed to it, and stop when they ask;', 'विज्ञापन सिर्फ़ उन्हीं को भेजेंगे जिन्होंने सहमति दी है, और मना करने पर बंद करेंगे;'],
          ['add your own customer list only if those people allowed you to keep and use their details;', 'अपनी ग्राहक सूची तभी जोड़ेंगे जब उन लोगों ने जानकारी रखने और इस्तेमाल करने की अनुमति दी हो;'],
          ['tell FastQue within 24 hours if details are lost, stolen or seen by someone who should not see them.', 'जानकारी खो जाए, चोरी हो या किसी ग़लत व्यक्ति को दिख जाए, तो 24 घंटे के भीतर FastQue को बताएँगे।'],
        ] },
      ],
    },
    {
      id: 'content',
      title: ['Photos, videos, messages and reviews', 'फ़ोटो, वीडियो, संदेश और रिव्यू'],
      body: [
        ['Upload only what you own or are allowed to use. For a customer\'s photo or video you need that customer\'s consent. You keep your rights, and you allow FastQue to show, resize and promote this content free of charge while your shop is listed.', 'सिर्फ़ वही अपलोड करें जो आपका हो या जिसके इस्तेमाल की आपको अनुमति हो। ग्राहक की फ़ोटो या वीडियो के लिए उस ग्राहक की सहमति चाहिए। अधिकार आपके पास ही रहते हैं; जब तक आपकी दुकान सूची में है, आप FastQue को इसे बिना शुल्क दिखाने, आकार बदलने और प्रचार में इस्तेमाल करने की अनुमति देते हैं।'],
        ['Do not write, buy or ask for false reviews, do not pose as a customer, and do not press a customer to change a review. Our Content and Review Policy applies to you and your staff.', 'झूठे रिव्यू न लिखें, न ख़रीदें, न माँगें। ग्राहक बनकर रिव्यू न दें और किसी पर रिव्यू बदलने का दबाव न डालें। हमारी कंटेंट और रिव्यू नीति आप पर और आपके स्टाफ़ पर लागू है।'],
      ],
    },
    {
      id: 'complaints',
      title: ['Customer complaints', 'ग्राहकों की शिकायतें'],
      body: [
        ['Name one person in your shop who handles complaints. Reply to a customer\'s complaint within 48 hours and settle it within one month. When FastQue sends you a complaint, answer FastQue within 48 hours with the facts.', 'दुकान में एक व्यक्ति तय करें जो शिकायतें देखे। ग्राहक की शिकायत का जवाब 48 घंटे में दें और एक महीने के भीतर उसे सुलझाएँ। FastQue आपको कोई शिकायत भेजे, तो 48 घंटे में तथ्यों के साथ FastQue को जवाब दें।'],
        ['FastQue may tell the customer what you answered and may help both sides, but the duty to settle the complaint stays with you.', 'FastQue आपका जवाब ग्राहक को बता सकता है और दोनों पक्षों की मदद कर सकता है, पर शिकायत सुलझाने की ज़िम्मेदारी आपकी ही रहती है।'],
      ],
    },
    {
      id: 'extra-services',
      title: ['Home services, products, jobs and AI tools', 'होम सर्विस, प्रोडक्ट, नौकरी और AI टूल'],
      body: [
        { list: [
          ['Home services: send only trained people whose identity you have checked. You are responsible for them during the whole visit.', 'होम सर्विस: सिर्फ़ प्रशिक्षित लोग भेजें जिनकी पहचान आपने जाँची हो। पूरी विज़िट के दौरान उनकी ज़िम्मेदारी आपकी है।'],
          ['Products: sell only genuine products with correct price, expiry date and origin, and accept returns as the law requires.', 'प्रोडक्ट: सिर्फ़ असली प्रोडक्ट सही कीमत, आख़िरी तारीख़ और मूल देश के साथ बेचें, और कानून के अनुसार वापसी लें।'],
          ['Jobs: post only real jobs, never take money from a candidate, and never offer work to a child.', 'नौकरी: सिर्फ़ असली नौकरी डालें, उम्मीदवार से कभी पैसे न लें और बच्चे को काम न दें।'],
          ['AI tools: a menu read from a photo, a description or an answer from the assistant can be wrong. Check it before you publish or use it; what you publish is yours.', 'AI टूल: फ़ोटो से पढ़ा गया मेन्यू, विवरण या असिस्टेंट का जवाब ग़लत हो सकता है। प्रकाशित या इस्तेमाल करने से पहले जाँच लें; जो आप प्रकाशित करते हैं उसकी ज़िम्मेदारी आपकी है।'],
        ] },
      ],
    },
    {
      id: 'fees',
      title: ['FastQue\'s fees', 'FastQue की फ़ीस'],
      body: [
        ['If a plan or service of FastQue costs money, you see the price and agree to it before you are charged. FastQue can change its fees for the future after telling you.', 'अगर FastQue के किसी प्लान या सर्विस की फ़ीस है, तो पैसे लेने से पहले आपको कीमत दिखाई जाएगी और आपकी सहमति ली जाएगी। FastQue आपको बताकर आगे के लिए फ़ीस बदल सकता है।'],
      ],
    },
    {
      id: 'misuse',
      title: ['What you must not do', 'जो आपको नहीं करना है'],
      body: [
        { list: [
          ['share your password or a one-time code, or let someone outside your business use your account;', 'अपना पासवर्ड या एक बार वाला कोड बाँटना, या व्यवसाय से बाहर के किसी को अपना खाता इस्तेमाल करने देना;'],
          ['create false bookings, false customers or false activity;', 'झूठी बुकिंग, झूठे ग्राहक या झूठी गतिविधि बनाना;'],
          ['copy, sell or attack FastQue\'s software, or collect other shops\' or customers\' data;', 'FastQue का सॉफ़्टवेयर कॉपी करना, बेचना या उस पर हमला करना, या दूसरी दुकानों या ग्राहकों का डेटा जमा करना;'],
          ['use FastQue\'s name or logo in a way that suggests FastQue owns or guarantees your shop. You may use your own FastQue link and QR.', 'FastQue का नाम या लोगो ऐसे इस्तेमाल करना जिससे लगे कि FastQue आपकी दुकान का मालिक है या उसकी गारंटी देता है। अपना FastQue लिंक और QR आप इस्तेमाल कर सकते हैं।'],
        ] },
      ],
    },
    {
      id: 'suspension',
      title: ['Suspending or closing a shop', 'दुकान रोकना या बंद करना'],
      body: [
        ['FastQue may remove content, or hide or suspend a shop, when information is false, customers are unsafe, complaints repeat, fraud is suspected, these terms are broken or the law requires it. Where possible we tell you the reason and give you a chance to put it right first.', 'जानकारी झूठी हो, ग्राहक असुरक्षित हों, बार-बार शिकायत आए, धोखाधड़ी का शक हो, ये शर्तें तोड़ी जाएँ या कानून कहे, तो FastQue कंटेंट हटा सकता है और दुकान को छिपा या रोक सकता है। जहाँ संभव हो, हम पहले कारण बताकर सुधार का मौक़ा देंगे।'],
        ['You can close your shop on FastQue at any time. Serve or properly settle the bookings you already have. Duties about past service, payments, customer details and claims continue after closing.', 'आप FastQue पर अपनी दुकान कभी भी बंद कर सकते हैं। जो बुकिंग पहले से हैं, उन्हें पूरा करें या ठीक से निपटाएँ। पुरानी सर्विस, भुगतान, ग्राहकों की जानकारी और दावों से जुड़ी ज़िम्मेदारियाँ बंद करने के बाद भी बनी रहती हैं।'],
      ],
    },
    {
      id: 'indemnity',
      title: ['You protect FastQue from claims about your shop', 'आपकी दुकान से जुड़े दावों से FastQue की रक्षा'],
      body: [
        ['You will pay FastQue, its directors and its employees for every claim, loss, fine and reasonable legal cost that arises from:', 'नीचे दी गई बातों से पैदा होने वाले हर दावे, नुकसान, जुर्माने और उचित कानूनी ख़र्च की भरपाई आप FastQue, उसके निदेशकों और कर्मचारियों को करेंगे:'],
        { list: [
          ['your service: late, missed, refused, faulty, unsafe or causing injury;', 'आपकी सर्विस: देर से, छूटी हुई, मना की गई, ख़राब, असुरक्षित या चोट पहुँचाने वाली;'],
          ['your staff, or a dispute between you and your staff or your customer;', 'आपका स्टाफ़, या आपके और स्टाफ़ या ग्राहक के बीच का झगड़ा;'],
          ['your information, prices, offers, photos or products;', 'आपकी जानकारी, कीमत, ऑफ़र, फ़ोटो या प्रोडक्ट;'],
          ['breaking a law, a licence condition, a tax rule or these terms;', 'कोई कानून, लाइसेंस की शर्त, टैक्स का नियम या ये शर्तें तोड़ना;'],
          ['misuse or loss of customer details by you or your staff.', 'आपके या आपके स्टाफ़ के हाथों ग्राहकों की जानकारी का ग़लत इस्तेमाल या नुकसान।'],
        ] },
        ['FastQue will tell you about such a claim soon and will let you answer it. You do not pay for loss that FastQue itself caused by its own negligence or wrongdoing.', 'FastQue ऐसे दावे के बारे में आपको जल्दी बताएगा और आपको जवाब देने देगा। जो नुकसान FastQue की अपनी लापरवाही या ग़लत काम से हुआ हो, उसे आप नहीं भरेंगे।'],
      ],
    },
    {
      id: 'liability',
      title: ['Limits of FastQue\'s responsibility', 'FastQue की ज़िम्मेदारी की सीमा'],
      body: [
        ['FastQue is provided as it is. It can be interrupted, and waiting times, distances, reports and AI results are estimates. Keep your own records of anything important.', 'FastQue जैसा है वैसा ही दिया जाता है। इसमें रुकावट आ सकती है, और इंतज़ार का समय, दूरी, रिपोर्ट और AI के नतीजे अनुमान हैं। ज़रूरी चीज़ों का अपना रिकॉर्ड भी रखें।'],
        ['As far as the law allows, FastQue is not responsible for lost income, lost customers, lost reputation or other indirect loss. For everything else its total responsibility to you is limited to the fees you paid FastQue in the three months before the event.', 'जहाँ तक कानून अनुमति देता है, FastQue कमाई, ग्राहक या साख के नुकसान या किसी दूसरे अप्रत्यक्ष नुकसान के लिए ज़िम्मेदार नहीं है। बाक़ी हर बात के लिए आपके प्रति उसकी कुल ज़िम्मेदारी उस फ़ीस तक सीमित है जो आपने घटना से पहले के तीन महीनों में FastQue को दी।'],
        ['Nothing in these terms removes a responsibility that the law does not allow to be removed.', 'ये शर्तें ऐसी किसी ज़िम्मेदारी को नहीं हटातीं जिसे हटाने की कानून अनुमति नहीं देता।'],
      ],
    },
    {
      id: 'events',
      title: ['Events nobody can control', 'जो घटनाएँ किसी के बस में नहीं'],
      body: [
        ['Neither side is at fault for a delay caused by events beyond control, such as flood, fire, epidemic, war, a government order, or a wide power or internet failure. Tell affected customers as soon as you can.', 'बाढ़, आग, महामारी, युद्ध, सरकारी आदेश या बड़े पैमाने पर बिजली या इंटरनेट बंद होने जैसी बस से बाहर की घटनाओं से हुई देरी के लिए कोई पक्ष दोषी नहीं है। प्रभावित ग्राहकों को जितनी जल्दी हो सके बताएँ।'],
      ],
    },
    {
      id: 'law',
      title: ['Law and disputes', 'कानून और विवाद'],
      body: [
        ['Indian law applies. If there is a dispute between you and FastQue, both sides first try to settle it by talking for 30 days after a written notice. After that, the courts at the place of FastQue\'s registered office decide.', 'भारतीय कानून लागू है। आपके और FastQue के बीच विवाद हो, तो लिखित सूचना के बाद दोनों पक्ष पहले 30 दिन बातचीत से सुलझाने की कोशिश करेंगे। उसके बाद फ़ैसला उस जगह की अदालतें करेंगी जहाँ FastQue का रजिस्टर्ड ऑफ़िस है।'],
        ['If one part of these terms is found invalid, the rest stays valid. You may not pass this agreement to someone else without FastQue\'s consent.', 'इन शर्तों का कोई एक हिस्सा अमान्य पाया जाए, तो बाक़ी हिस्से मान्य रहेंगे। FastQue की सहमति के बिना आप यह समझौता किसी और को नहीं सौंप सकते।'],
      ],
    },
    {
      id: 'changes',
      title: ['Changes, notices and language', 'बदलाव, सूचना और भाषा'],
      body: [
        ['When these terms change in an important way, FastQue shows them to you again and asks you to accept them. FastQue may send notices in the app, on the website, or to your email or phone.', 'इन शर्तों में कोई ज़रूरी बदलाव होने पर FastQue इन्हें फिर दिखाएगा और आपकी सहमति माँगेगा। FastQue सूचना ऐप में, वेबसाइट पर या आपके ईमेल या फ़ोन पर भेज सकता है।'],
        ['The Privacy Policy explains how FastQue uses your own data. It is a separate notice. These terms are written in English; Hindi and Hinglish are given to help you. If they differ, the English text applies.', 'FastQue आपके अपने डेटा का इस्तेमाल कैसे करता है, यह प्राइवेसी पॉलिसी में लिखा है। वह एक अलग सूचना है। ये शर्तें अंग्रेज़ी में लिखी गई हैं; हिंदी और हिंग्लिश आपकी मदद के लिए हैं। दोनों में फ़र्क़ हो, तो अंग्रेज़ी वाला पाठ लागू होगा।'],
        ['Questions: support@fastque.com.', 'सवाल हो तो लिखें: support@fastque.com।'],
      ],
    },
  ],
};

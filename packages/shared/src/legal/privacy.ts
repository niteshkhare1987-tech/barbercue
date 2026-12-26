import type { LegalBlock, LegalDocument } from './meta';

/**
 * The notice under the Digital Personal Data Protection Act, 2023. Every new feature or company that
 * touches personal data needs its line here in the same release. Payment wording depends on whether
 * online payment is switched on.
 */
export function privacyPolicy(onlinePayment: boolean): LegalDocument {
  const payment: LegalBlock[] = onlinePayment
    ? [
        ['Opening a UPI app, scanning a salon\'s QR or returning to FastQue does not make FastQue mark a direct payment to a salon as paid or verify its settlement.', 'UPI ऐप खोलने, सैलून का QR स्कैन करने या FastQue पर लौटने से FastQue सैलून को किए गए सीधे भुगतान को चुकाया हुआ नहीं मानता और उसके पहुँचने की जाँच नहीं करता।'],
        ['When you pay online through FastQue, our payment partner Razorpay processes the payment. FastQue receives the payment and order numbers, amount, status, the kind of payment (for example UPI or card) and the refund status. FastQue does not receive or store your card number, CVV, UPI PIN or one-time code.', 'जब आप FastQue के ज़रिए ऑनलाइन भुगतान करते हैं, तो हमारा पेमेंट पार्टनर Razorpay उसे पूरा करता है। FastQue को भुगतान और ऑर्डर का नंबर, रकम, स्थिति, भुगतान का प्रकार (जैसे UPI या कार्ड) और रिफ़ंड की स्थिति मिलती है। आपका कार्ड नंबर, CVV, UPI PIN या एक बार वाला कोड FastQue को नहीं मिलता और न वह उसे रखता है।'],
      ]
    : [
        ['FastQue is not a payment gateway. Opening a UPI app, scanning a QR or returning to FastQue does not make FastQue mark a payment as paid or verify settlement.', 'FastQue पेमेंट गेटवे नहीं है। UPI ऐप खोलने, QR स्कैन करने या FastQue पर लौटने से FastQue किसी भुगतान को चुकाया हुआ नहीं मानता और उसके पहुँचने की जाँच नहीं करता।'],
      ];
  return {
    path: '/privacy-policy',
    updated: '2026-12-26',
    title: ['Privacy Policy', 'प्राइवेसी पॉलिसी'],
    lead: [
      'This is FastQue\'s notice about personal data in the mobile app and on fastque.com. It says which data we use, why, who receives it and what you can ask for. FastQue is operated by FastQue Digital Technology Private Limited, which decides why and how your data is used on FastQue. A salon you visit also uses your booking details to serve you and is responsible for its own use of them.',
      'यह मोबाइल ऐप और fastque.com पर निजी डेटा के बारे में FastQue की सूचना है। इसमें लिखा है कि हम कौन सा डेटा इस्तेमाल करते हैं, क्यों, वह किसे मिलता है और आप क्या माँग सकते हैं। FastQue को FastQue Digital Technology Private Limited चलाती है, और वही तय करती है कि FastQue पर आपका डेटा क्यों और कैसे इस्तेमाल हो। आप जिस सैलून में जाते हैं, वह भी सर्विस देने के लिए आपकी बुकिंग की जानकारी इस्तेमाल करता है और अपने इस्तेमाल के लिए ख़ुद ज़िम्मेदार है।',
    ],
    short: [
      ['We use your data to run bookings, live lines and the features you ask for. We do not sell it.', 'हम आपका डेटा बुकिंग, लाइव लाइन और आपकी माँगी सुविधाएँ चलाने के लिए इस्तेमाल करते हैं। हम उसे बेचते नहीं हैं।'],
      ['Cookies for analytics and advertising, and phone permissions, are used only if you allow them.', 'आँकड़ों और विज्ञापन की कुकी और फ़ोन की अनुमतियाँ तभी इस्तेमाल होती हैं जब आप इजाज़त दें।'],
      ['You can see, correct and delete your data and complain to us at any time.', 'आप कभी भी अपना डेटा देख, ठीक कर और हटा सकते हैं, और हमसे शिकायत कर सकते हैं।'],
    ],
    sections: [
      {
        id: 'rights',
        title: ['Your rights under the Digital Personal Data Protection Act, 2023', 'डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 के तहत आपके अधिकार'],
        body: [
          ['The Act\'s main duties for companies apply from May 2027. You can use the rights below now.', 'कंपनियों के लिए इस कानून की मुख्य ज़िम्मेदारियाँ मई 2027 से लागू होती हैं। नीचे दिए अधिकार आप अभी से इस्तेमाल कर सकते हैं।'],
          { heading: ['Your consent', 'आपकी सहमति'] },
          ['FastQue asks before it uses optional data: analytics and marketing cookies, and your phone\'s location, camera, photos, microphone and notifications. You can refuse any of these and still book a salon. Other data, such as your phone number or email and your booking details, is needed to provide the service you ask for.', 'ज़रूरी न होने वाला डेटा इस्तेमाल करने से पहले FastQue पूछता है: आँकड़ों और मार्केटिंग की कुकी, और आपके फ़ोन की लोकेशन, कैमरा, फ़ोटो, माइक्रोफ़ोन और सूचनाएँ। आप इनमें से किसी को भी मना करके सैलून बुक कर सकते हैं। बाक़ी डेटा, जैसे फ़ोन नंबर या ईमेल और बुकिंग की जानकारी, आपकी माँगी सर्विस देने के लिए ज़रूरी है।'],
          ['You can withdraw your consent at any time, as easily as you gave it. Turn off a phone permission in your phone\'s settings, change your cookie choice here, or email us. This does not affect what was done before.', 'आप अपनी सहमति कभी भी उतनी ही आसानी से वापस ले सकते हैं जितनी आसानी से दी थी। फ़ोन की अनुमति फ़ोन की सेटिंग में बंद करें, कुकी की पसंद यहाँ बदलें, या हमें ईमेल करें। इससे पहले हो चुके काम पर असर नहीं पड़ता।'],
          { cookieChoice: true },
          { heading: ['What you can ask for', 'आप क्या माँग सकते हैं'] },
          { list: [
            ['Access: which personal data FastQue holds about you, how it is used and which companies received it.', 'जानकारी: FastQue के पास आपका कौन सा निजी डेटा है, वह कैसे इस्तेमाल होता है और किन कंपनियों को मिला।'],
            ['Correction: to correct, complete or update your data. You can also edit your name, gender, address and contact email in your profile.', 'सुधार: अपना डेटा ठीक, पूरा या अपडेट करवाना। नाम, जेंडर, पता और संपर्क ईमेल आप प्रोफ़ाइल में ख़ुद भी बदल सकते हैं।'],
            ['Erasure: to delete your account or particular data, unless a law requires FastQue to keep it.', 'हटाना: अपना खाता या कोई ख़ास डेटा हटवाना, जब तक कोई कानून FastQue को उसे रखने को न कहे।'],
            ['Nomination: to name another person who can use these rights if you die or cannot use them yourself.', 'नामांकन: किसी और का नाम देना जो आपकी मृत्यु होने पर या आपके असमर्थ होने पर ये अधिकार इस्तेमाल कर सके।'],
            ['Complaint: to have a grievance answered.', 'शिकायत: अपनी शिकायत का जवाब पाना।'],
          ] },
          ['To use a right, email support@fastque.com from the email address on your account, or include your registered phone number. FastQue may first check that the account is yours. Never send a password, one-time code or UPI PIN.', 'अधिकार इस्तेमाल करने के लिए अपने खाते वाले ईमेल से support@fastque.com पर लिखें, या अपना रजिस्टर्ड फ़ोन नंबर लिखें। FastQue पहले यह जाँच सकता है कि खाता आपका ही है। पासवर्ड, एक बार वाला कोड या UPI PIN कभी न भेजें।'],
          { heading: ['Children', 'बच्चे'] },
          ['A FastQue account is for people aged 18 or over. A parent or guardian can book a visit for a child. If you think a child has given FastQue personal data without a parent\'s consent, email us and we will delete it.', 'FastQue का खाता 18 साल या ज़्यादा उम्र के लोगों के लिए है। माता-पिता या अभिभावक बच्चे के लिए विज़िट बुक कर सकते हैं। अगर आपको लगता है कि किसी बच्चे ने माता-पिता की सहमति के बिना FastQue को निजी डेटा दिया है, तो हमें ईमेल करें, हम उसे हटा देंगे।'],
        ],
      },
      {
        id: 'data',
        title: ['Information FastQue handles', 'FastQue कौन सी जानकारी रखता है'],
        body: [
          { heading: ['Account and sign-in', 'खाता और लॉगिन'] },
          ['Email address, phone number, account role, language and session details. Depending on the account you sign in with a code sent to your phone, an email and password, Google or Apple. You may add your name, gender, address, contact email and a picture.', 'ईमेल, फ़ोन नंबर, खाते का प्रकार, भाषा और लॉगिन की जानकारी। खाते के हिसाब से आप फ़ोन पर आए कोड, ईमेल और पासवर्ड, Google या Apple से लॉगिन करते हैं। आप चाहें तो नाम, जेंडर, पता, संपर्क ईमेल और तस्वीर जोड़ सकते हैं।'],
          ['When you accept our terms, we keep the version, date and time, language, internet address and type of device as proof. When a customer account is deleted, the internet address and device are removed.', 'जब आप हमारी शर्तें मानते हैं, तो सबूत के तौर पर हम संस्करण, तारीख़ और समय, भाषा, इंटरनेट पता और डिवाइस का प्रकार रखते हैं। ग्राहक का खाता हटने पर इंटरनेट पता और डिवाइस की जानकारी हटा दी जाती है।'],
          { heading: ['Location', 'लोकेशन'] },
          ['The app asks for your precise location only when you choose a feature that needs it, such as salons near you or setting the location of your shop. FastQue does not track location in the background through these features. You can also share your location in a chat. The location of a home-service professional can be shown to the customer during a visit, and a worker\'s location can be recorded when checking in to a work assignment.', 'ऐप आपकी सटीक लोकेशन तभी माँगता है जब आप ऐसी सुविधा चुनें जिसे इसकी ज़रूरत हो, जैसे आसपास के सैलून या अपनी दुकान की लोकेशन सेट करना। इन सुविधाओं से FastQue पीछे-पीछे लोकेशन नहीं देखता। आप चैट में भी लोकेशन बाँट सकते हैं। विज़िट के दौरान होम सर्विस प्रोफ़ेशनल की लोकेशन ग्राहक को दिख सकती है, और काम पर पहुँचने पर कामगार की लोकेशन दर्ज हो सकती है।'],
          ['FastQue\'s own field sales employees: only after the employee agrees to a notice, FastQue records their location during working hours, never before 7 AM or after 9 PM, and the place and photo of each salon visit, to verify visits and plan field work. Only authorised FastQue managers can see it. By default locations are deleted after 90 days and visit photos after 180 days. This never applies to customers, salon owners or salon staff.', 'FastQue के अपने फ़ील्ड सेल्स कर्मचारी: कर्मचारी के सूचना पर सहमति देने के बाद ही FastQue काम के समय उनकी लोकेशन दर्ज करता है, सुबह 7 बजे से पहले और रात 9 बजे के बाद कभी नहीं, और हर सैलून विज़िट की जगह और फ़ोटो भी, ताकि विज़िट की पुष्टि और फ़ील्ड के काम की योजना हो सके। इसे सिर्फ़ FastQue के अधिकार वाले मैनेजर देख सकते हैं। सामान्य तौर पर लोकेशन 90 दिन और विज़िट की फ़ोटो 180 दिन बाद हटा दी जाती है। यह ग्राहकों, सैलून मालिकों या सैलून के स्टाफ़ पर कभी लागू नहीं होता।'],
          { heading: ['Bookings, lines and salons', 'बुकिंग, लाइन और सैलून'] },
          ['Salon, service, staff choice, time, status, changes, place in the line and amount. FastQue reminds you before an appointment; your reply that you are coming, and the salon\'s note whether you came, are kept with the booking. If you ask to be told when a time opens, FastQue keeps the salon, day and services you chose until that day is over. If you buy a package at a salon, the salon enters your phone number and, if you give it, your name; FastQue keeps them with what you paid, what you used and any refund, shows the package in your account and gives the salon a private link to send you. Salon owners give shop details, services, hours, staff and chairs. A salon can add the name, phone number and email of a customer who walks in, or a list of its own customers. If you have not come for a month, a salon you visited may ask you to book again; you can turn offers off in your notification settings.', 'सैलून, सर्विस, स्टाफ़ की पसंद, समय, स्थिति, बदलाव, लाइन में जगह और रकम। अपॉइंटमेंट से पहले FastQue आपको याद दिलाता है; आपका "आ रहा हूँ" जवाब और आप आए या नहीं, यह सैलून का नोट बुकिंग के साथ रखा जाता है। अगर आप कहें कि समय खुलने पर बताया जाए, तो FastQue आपका चुना सैलून, दिन और सर्विस उस दिन के ख़त्म होने तक रखता है। अगर आप सैलून से पैकेज लें, तो सैलून आपका फ़ोन नंबर और, आप बताएँ तो, नाम दर्ज करता है; FastQue इन्हें आपके दिए पैसे, ली हुई सर्विस और रिफ़ंड के साथ रखता है, पैकेज आपके खाते में दिखाता है और सैलून को आपको भेजने के लिए एक निजी लिंक देता है। सैलून मालिक दुकान की जानकारी, सर्विस, समय, स्टाफ़ और कुर्सियों की जानकारी देते हैं। सैलून सीधे आए ग्राहक का नाम, फ़ोन नंबर और ईमेल, या अपने ग्राहकों की सूची जोड़ सकता है। अगर आप एक महीने से नहीं आए, तो जिस सैलून में आप गए थे वह आपको फिर से बुक करने को कह सकता है; ऑफ़र आप नोटिफ़िकेशन सेटिंग में बंद कर सकते हैं।'],
          ['If our team contacts a business about joining FastQue, we keep its contact details and notes. A conversation is recorded only with consent, and Google Gemini may turn the recording into notes.', 'हमारी टीम किसी व्यवसाय से FastQue से जुड़ने के बारे में बात करे, तो हम उसका संपर्क और नोट रखते हैं। बातचीत सिर्फ़ सहमति से रिकॉर्ड होती है, और Google Gemini रिकॉर्डिंग को नोट में बदल सकता है।'],
          ['To find salons that may want to join, FastQue can keep business details from public listings, salon websites, public posts and advertising forms, such as the salon name, address, business phone or email and where we found them. If a salon owner asks us to call, we keep the name, number, message and the time of consent. To be removed and not contacted again, write to support@fastque.com.', 'FastQue से जुड़ने वाले सैलून ढूँढने के लिए FastQue सार्वजनिक सूचियों, सैलून की वेबसाइट, सार्वजनिक पोस्ट और विज्ञापन के फ़ॉर्म से व्यवसाय की जानकारी रख सकता है, जैसे सैलून का नाम, पता, व्यवसाय का फ़ोन या ईमेल, और वह कहाँ से मिली। सैलून मालिक ख़ुद फ़ोन करने को कहे, तो हम नाम, नंबर, संदेश और सहमति का समय रखते हैं। अपनी जानकारी हटवाने और दोबारा संपर्क न किए जाने के लिए support@fastque.com पर लिखें।'],
          { heading: ['Messages with a salon', 'सैलून के साथ संदेश'] },
          ['FastQue stores the messages, files and voice notes you send in FastQue chat, so that you and the salon can read them. FastQue\'s team does not browse chats. An authorised team member can open one only for a stated reason, such as a support request or an abuse report, and that access is recorded.', 'FastQue चैट में भेजे गए संदेश, फ़ाइलें और वॉइस नोट FastQue रखता है ताकि आप और सैलून उन्हें पढ़ सकें। FastQue की टीम चैट यूँ ही नहीं देखती। अधिकार वाला सदस्य किसी बताए गए कारण से ही, जैसे मदद का अनुरोध या दुरुपयोग की शिकायत, चैट खोल सकता है और यह दर्ज होता है।'],
          { heading: ['Home services, orders, jobs and work', 'होम सर्विस, ऑर्डर, नौकरी और काम'] },
          { list: [
            ['Home services: the address and map location of the visit, the contact name and phone number, and the services booked.', 'होम सर्विस: विज़िट का पता और नक्शे पर जगह, संपर्क का नाम और फ़ोन नंबर, और बुक की गई सर्विस।'],
            ['Shop orders: your name, phone number, email, delivery and billing address, and the products ordered.', 'दुकान के ऑर्डर: आपका नाम, फ़ोन नंबर, ईमेल, डिलीवरी और बिल का पता, और ऑर्डर किए गए प्रोडक्ट।'],
            ['Jobs: the profile you create, such as name, date of birth, contact details, skills, work history and references, and your applications. Employers see it according to the visibility you choose. Add a reference only with that person\'s permission.', 'नौकरी: आपकी बनाई प्रोफ़ाइल, जैसे नाम, जन्म तिथि, संपर्क, हुनर, काम का अनुभव और जान-पहचान वाले, और आपके आवेदन। नियोक्ता इसे आपकी चुनी सेटिंग के अनुसार देखते हैं। किसी का नाम उनकी अनुमति से ही जोड़ें।'],
            ['Work assignments: name, date of birth, college, and the UPI ID or bank account used to pay you. Bank account numbers are stored encrypted.', 'काम के असाइनमेंट: नाम, जन्म तिथि, कॉलेज, और वह UPI ID या बैंक खाता जिस पर आपको भुगतान होता है। बैंक खाता नंबर एन्क्रिप्ट करके रखे जाते हैं।'],
          ] },
          { heading: ['Payments and credits', 'भुगतान और क्रेडिट'] },
          ['A salon may upload a payment QR, from which FastQue can read the UPI ID and payee name. FastQue shows the amount to pay and the salon\'s QR. FastQue Credits are promotional credits recorded against your account.', 'सैलून पेमेंट QR अपलोड कर सकता है, जिससे FastQue UPI ID और पाने वाले का नाम पढ़ सकता है। FastQue देय रकम और सैलून का QR दिखाता है। FastQue Credits प्रमोशन के क्रेडिट हैं जो आपके खाते में दर्ज होते हैं।'],
          ...payment,
          { heading: ['Photos and reviews', 'फ़ोटो और रिव्यू'] },
          ['Salon owners can upload shop, gallery and QR pictures. Your rating and review text can appear on the salon\'s public page, without your name, and the owner can reply.', 'सैलून मालिक दुकान, गैलरी और QR की तस्वीरें अपलोड कर सकते हैं। आपकी रेटिंग और रिव्यू सैलून के सार्वजनिक पेज पर बिना आपके नाम के दिख सकते हैं, और मालिक जवाब दे सकता है।'],
          ['The Style Advisor makes hairstyle previews from a photo you choose. FastQue does not store that original photo; it is held only until the preview is made or the request ends. Previews are currently made on FastQue\'s own computer. If FastQue uses Google\'s Gemini service instead, that service receives the photo. Previews and looks you save are kept in private storage until you delete them. If you choose a look for your next visit, that salon can see it until 7 days after the visit.', 'स्टाइल एडवाइज़र आपकी चुनी फ़ोटो से हेयरस्टाइल की झलक बनाता है। वह असली फ़ोटो FastQue जमा नहीं करता; वह सिर्फ़ झलक बनने या अनुरोध ख़त्म होने तक रहती है। अभी झलक FastQue के अपने कंप्यूटर पर बनती है। अगर FastQue इसके लिए Google की Gemini सर्विस इस्तेमाल करे, तो फ़ोटो उस सर्विस को जाती है। सेव की हुई झलक और लुक निजी स्टोरेज में तब तक रहते हैं जब तक आप उन्हें न हटाएँ। अगली विज़िट के लिए लुक चुनने पर वह सैलून उसे विज़िट के 7 दिन बाद तक देख सकता है।'],
          ['In the AI Marketing Studio a salon owner can turn chosen photos and videos of the shop\'s work into a reel or post. They are processed on FastQue\'s server and kept in private storage until the owner deletes them or the project has not been changed for a set time, at present 180 days. The owner must have the permission of every person shown. FastQue does not publish them; the owner decides where to share.', 'AI मार्केटिंग स्टूडियो में सैलून मालिक दुकान के काम की चुनी हुई फ़ोटो और वीडियो से रील या पोस्ट बना सकता है। ये FastQue के सर्वर पर तैयार होते हैं और निजी स्टोरेज में तब तक रहते हैं जब तक मालिक उन्हें हटा न दे या प्रोजेक्ट में तय समय, अभी 180 दिन, तक कोई बदलाव न हो। दिखने वाले हर व्यक्ति की इजाज़त लेना मालिक की ज़िम्मेदारी है। FastQue इन्हें प्रकाशित नहीं करता; कहाँ शेयर करना है, यह मालिक तय करता है।'],
          ['A photo of a salon\'s price list is read by AI to fill in its services. FastQue may also use it to improve its own AI.', 'सैलून की रेट लिस्ट की फ़ोटो AI पढ़ता है ताकि सर्विस भरी जा सकें। FastQue इसे अपने AI को बेहतर बनाने में भी इस्तेमाल कर सकता है।'],
          { heading: ['FastQue Assistant', 'FastQue असिस्टेंट'] },
          ['What you type or say to the Assistant is sent to an AI service so that it can understand the request. Speech is turned into text by your phone\'s or browser\'s own speech service. FastQue does not keep the audio or the text of what you say; it keeps a record of the action taken.', 'असिस्टेंट को आप जो लिखते या बोलते हैं, वह समझने के लिए एक AI सर्विस को भेजा जाता है। बोली हुई बात को आपके फ़ोन या ब्राउज़र की अपनी सर्विस लिखावट में बदलती है। FastQue आवाज़ या आपकी कही बात नहीं रखता; वह सिर्फ़ किए गए काम का रिकॉर्ड रखता है।'],
          { heading: ['Notifications, support and website visits', 'सूचनाएँ, मदद और वेबसाइट विज़िट'] },
          ['If you allow notifications, FastQue keeps a push token for your device and your preferences. When you report a problem, we keep your text, screenshots and the app version. Only if you allow it, FastQue measures how fastque.com is used; see fastque.com/privacy/analytics.', 'सूचनाओं की इजाज़त देने पर FastQue आपके डिवाइस का पुश टोकन और आपकी पसंद रखता है। समस्या बताने पर हम आपका लिखा हुआ, स्क्रीनशॉट और ऐप का संस्करण रखते हैं। आपकी इजाज़त से ही FastQue देखता है कि fastque.com कैसे इस्तेमाल होती है; देखें fastque.com/privacy/analytics।'],
        ],
      },
      {
        id: 'use',
        title: ['How FastQue uses information', 'FastQue जानकारी का क्या करता है'],
        body: [
          { list: [
            ['Sign you in, protect accounts and allow each person only what their role permits.', 'आपको लॉगिन कराना, खातों की सुरक्षा करना और हर व्यक्ति को सिर्फ़ उसके अधिकार का काम करने देना।'],
            ['Show salons, services, free times, bookings and live lines, and run bookings, changes, cancellations and credits.', 'सैलून, सर्विस, ख़ाली समय, बुकिंग और लाइव लाइन दिखाना, और बुकिंग, बदलाव, रद्द करना और क्रेडिट चलाना।'],
            ['Let salon owners manage their shop, staff, services, photos and payments.', 'सैलून मालिकों को दुकान, स्टाफ़, सर्विस, फ़ोटो और भुगतान सँभालने देना।'],
            ['Carry messages, and run the home visits, orders, job applications and work assignments you ask for.', 'संदेश पहुँचाना, और आपकी माँगी होम विज़िट, ऑर्डर, नौकरी के आवेदन और काम के असाइनमेंट चलाना।'],
            ['Answer the Assistant, make style previews and send the notifications you allow.', 'असिस्टेंट के जवाब देना, स्टाइल की झलक बनाना और आपकी इजाज़त वाली सूचनाएँ भेजना।'],
            ['Answer complaints, prevent misuse, find faults, keep records of important actions and follow the law.', 'शिकायतों का जवाब देना, दुरुपयोग रोकना, ख़राबी ढूँढना, ज़रूरी कामों का रिकॉर्ड रखना और कानून मानना।'],
            ['Measure how the website is used, if you allow it.', 'आपकी इजाज़त हो तो यह देखना कि वेबसाइट कैसे इस्तेमाल होती है।'],
          ] },
        ],
      },
      {
        id: 'sharing',
        title: ['Who receives information', 'जानकारी किसे मिलती है'],
        body: [
          ['FastQue does not sell personal data. The salon you book receives the details it needs to serve you. These companies help us provide FastQue:', 'FastQue निजी डेटा नहीं बेचता। आप जिस सैलून को बुक करते हैं उसे सर्विस देने के लिए ज़रूरी जानकारी मिलती है। ये कंपनियाँ FastQue चलाने में हमारी मदद करती हैं:'],
          { list: [
            ['Google and Apple sign-in: they check who you are, and FastQue receives the verified identity. Apple lets you hide your email.', 'Google और Apple लॉगिन: वे आपकी पहचान जाँचते हैं और FastQue को जाँची हुई पहचान मिलती है। Apple में आप अपना ईमेल छिपा सकते हैं।'],
            ['2Factor: sends the sign-in code to your phone number by SMS.', '2Factor: लॉगिन कोड SMS से आपके फ़ोन नंबर पर भेजता है।'],
            ['Google Gemini and Groq: AI services that help the Assistant understand a request. Gemini may also read a price-list photo or a recorded conversation. FastQue also uses its own AI for this work.', 'Google Gemini और Groq: AI सर्विस जो असिस्टेंट को बात समझने में मदद करती हैं। Gemini रेट लिस्ट की फ़ोटो या रिकॉर्ड की गई बातचीत भी पढ़ सकता है। FastQue इस काम के लिए अपना AI भी इस्तेमाल करता है।'],
            ['Expo, Google and Apple: deliver notifications to your phone.', 'Expo, Google और Apple: आपके फ़ोन तक सूचनाएँ पहुँचाते हैं।'],
            ['Resend: sends FastQue\'s emails, such as password resets, invitations and account messages.', 'Resend: FastQue के ईमेल भेजता है, जैसे पासवर्ड बदलना, निमंत्रण और खाते के संदेश।'],
            ['Hosting companies: provide the servers, database and file storage FastQue runs on.', 'होस्टिंग कंपनियाँ: वे सर्वर, डेटाबेस और फ़ाइल स्टोरेज देती हैं जिन पर FastQue चलता है।'],
            ['Meta Pixel, only if you allow advertising measurement: Meta receives page views, searches, salon views, confirmed bookings, and browser and network details. FastQue also honours the Global Privacy Control signal.', 'Meta Pixel, सिर्फ़ विज्ञापन मापने की आपकी इजाज़त पर: Meta को देखे गए पेज, खोज, देखे गए सैलून, पक्की बुकिंग और ब्राउज़र और नेटवर्क की जानकारी मिलती है। FastQue Global Privacy Control सिग्नल को भी मानता है।'],
            ...(onlinePayment ? [['Razorpay: processes online payments, refunds and settlements made through FastQue and receives the payment details you enter in its checkout.', 'Razorpay: FastQue के ज़रिए हुए ऑनलाइन भुगतान, रिफ़ंड और सेटलमेंट पूरा करता है और उसके चेकआउट में भरी गई भुगतान की जानकारी पाता है।'] as const] : []),
            ['WhatsApp, maps, UPI apps and other services you open from FastQue: their own privacy policy applies.', 'WhatsApp, नक्शे, UPI ऐप और FastQue से खुलने वाली दूसरी सर्विस: उन पर उनकी अपनी प्राइवेसी पॉलिसी लागू होती है।'],
          ] },
          ['Some of these companies process data outside India. FastQue may also share data when a law or a lawful order requires it, or with a shop or customer when a complaint between them has to be settled. This policy is updated when a new company starts to receive personal data for FastQue.', 'इनमें से कुछ कंपनियाँ भारत के बाहर डेटा रखती या इस्तेमाल करती हैं। कानून या कानूनी आदेश की ज़रूरत पर, या दुकान और ग्राहक के बीच की शिकायत सुलझाने के लिए भी FastQue उन्हें ज़रूरी जानकारी दे सकता है। कोई नई कंपनी FastQue के लिए निजी डेटा पाने लगे, तो यह पॉलिसी अपडेट की जाती है।'],
        ],
      },
      {
        id: 'advertising',
        title: ['Advertising choices', 'विज्ञापन की पसंद'],
        body: [
          ['Advertising measurement is off until you allow it. You can refuse or withdraw your permission at any time under "Advertising choices" on the website.', 'विज्ञापन मापना तब तक बंद रहता है जब तक आप इजाज़त न दें। वेबसाइट पर "Advertising choices" में आप कभी भी मना कर सकते हैं या इजाज़त वापस ले सकते हैं।'],
        ],
      },
      {
        id: 'retention',
        title: ['How long we keep it, and deletion', 'हम इसे कब तक रखते हैं, और हटाना'],
        body: [
          ['FastQue keeps account, booking, line, credit and operational records while they are needed to run the service, keep it secure and follow the law. There is no single automatic deletion period for all of them.', 'FastQue खाते, बुकिंग, लाइन, क्रेडिट और कामकाज के रिकॉर्ड तब तक रखता है जब तक वे सर्विस चलाने, सुरक्षा और कानून मानने के लिए ज़रूरी हैं। इन सबके लिए अपने आप हटने की कोई एक तय अवधि नहीं है।'],
          ['A customer can delete the account in the app under You > Security > Delete account. This removes the account\'s phone number, email, name, profile and picture, sign-in methods and sessions, one-time codes, reviews and replies to them, device registrations, preferences and notifications. Booking, credit, subscription and security records may remain only without your identity.', 'ग्राहक ऐप में आप > सुरक्षा > खाता हटाएँ से खाता हटा सकता है। इससे खाते का फ़ोन नंबर, ईमेल, नाम, प्रोफ़ाइल और तस्वीर, लॉगिन के तरीक़े और सेशन, एक बार वाले कोड, रिव्यू और उनके जवाब, डिवाइस, पसंद और सूचनाएँ हट जाती हैं। बुकिंग, क्रेडिट, सब्सक्रिप्शन और सुरक्षा के रिकॉर्ड सिर्फ़ बिना आपकी पहचान के रह सकते हैं।'],
          ['To also delete chat messages, saved looks, home-service addresses, shop orders, or a job or work profile, email support@fastque.com. We delete them unless a law requires a record to be kept. Without the app, use fastque.com/account-deletion.', 'चैट के संदेश, सेव किए लुक, होम सर्विस के पते, दुकान के ऑर्डर, या नौकरी या काम की प्रोफ़ाइल भी हटवानी हो, तो support@fastque.com पर लिखें। कानून रिकॉर्ड रखने को न कहे, तो हम उन्हें हटा देते हैं। ऐप न हो, तो fastque.com/account-deletion इस्तेमाल करें।'],
        ],
      },
      {
        id: 'contact',
        title: ['Grievances and contact', 'शिकायत और संपर्क'],
        body: [
          ['Write to support@fastque.com with the subject "Privacy". FastQue answers a grievance about personal data within 30 days. If the answer does not settle it, you can complain to the Data Protection Board of India.', 'विषय में "Privacy" लिखकर support@fastque.com पर भेजें। निजी डेटा की शिकायत का जवाब FastQue 30 दिन के भीतर देता है। जवाब से बात न बने, तो आप भारतीय डेटा संरक्षण बोर्ड से शिकायत कर सकते हैं।'],
        ],
      },
      {
        id: 'security',
        title: ['Security and data breaches', 'सुरक्षा और डेटा लीक'],
        body: [
          ['FastQue uses encrypted connections, signed-in sessions, role-based access and checks on the server. No system is completely safe, so please keep your sign-in details and phone secure.', 'FastQue एन्क्रिप्टेड कनेक्शन, सुरक्षित लॉगिन, भूमिका के हिसाब से एक्सेस और सर्वर पर जाँच इस्तेमाल करता है। कोई भी सिस्टम पूरी तरह सुरक्षित नहीं होता, इसलिए अपना लॉगिन और फ़ोन सुरक्षित रखें।'],
          ['If a breach affects your personal data, FastQue will tell you without delay through your account, email or phone number: what happened, what it may mean for you, what we are doing, what you can do and whom to contact. FastQue will also report it to the Data Protection Board of India and other authorities as the law requires.', 'किसी लीक का असर आपके निजी डेटा पर हो, तो FastQue बिना देरी आपके खाते, ईमेल या फ़ोन नंबर पर बताएगा: क्या हुआ, आप पर क्या असर हो सकता है, हम क्या कर रहे हैं, आप क्या कर सकते हैं और किससे संपर्क करें। कानून के अनुसार FastQue भारतीय डेटा संरक्षण बोर्ड और दूसरे अधिकारियों को भी सूचित करेगा।'],
        ],
      },
      {
        id: 'changes',
        title: ['Changes to this policy', 'इस पॉलिसी में बदलाव'],
        body: [
          ['FastQue updates this policy when its use of data or the companies involved change. The date at the top shows the last change. If a translation differs, the English text applies.', 'डेटा के इस्तेमाल या जुड़ी कंपनियों में बदलाव होने पर FastQue यह पॉलिसी अपडेट करता है। ऊपर की तारीख़ आख़िरी बदलाव बताती है। अनुवाद में फ़र्क़ हो, तो अंग्रेज़ी वाला पाठ लागू होगा।'],
        ],
      },
    ],
  };
}

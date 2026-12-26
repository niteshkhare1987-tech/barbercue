import { Text, View } from 'react-native';
import { mayApproveStock } from '@barbercue/shared';
import { CardTitle, DashCard, LinkRow } from '../dashboard/parts';
import { BranchPicker, useInv, useInvStyles, useInvText } from './ui';

export function SettingsPage() {
  const inv = useInv();
  const s = useInvStyles();
  const { say } = useInvText();
  const owner = mayApproveStock(inv.role);
  return (
    <View style={s.gap}>
      <BranchPicker />
      <DashCard>
        <LinkRow icon="person" title={say('Approvals', 'मंज़ूरी')} note={say('Write-offs and corrections sent by managers', 'मैनेजर के भेजे नुकसान और सुधार')} onPress={() => inv.go({ page: 'approvals' })} />
        <LinkRow icon="bulb" title={say('Reorder settings and alerts', 'दोबारा मँगाने की सेटिंग और सूचना')} note={say('Delivery days, cushion and daily alerts', 'डिलीवरी के दिन, अतिरिक्त दिन और रोज़ की सूचना')} onPress={() => inv.go({ page: 'predictions' })} />
        <LinkRow icon="layers" title={say('Categories', 'श्रेणियाँ')} onPress={() => inv.go({ page: 'categories' })} />
        <LinkRow icon="group" title={say('Suppliers', 'सप्लायर')} onPress={() => inv.go({ page: 'suppliers' })} />
        <LinkRow icon="scan" title={say('Catalogue and barcodes', 'सूची और बारकोड')} note={say('Link a barcode to a product, or send a new one to FastQue', 'उत्पाद से बारकोड जोड़ें, या नया FastQue को भेजें')} onPress={() => inv.go({ page: 'catalog' })} />
        <LinkRow icon="receipt" title={say('Import from Excel or CSV', 'Excel या CSV से जोड़ें')} onPress={() => inv.go({ page: 'import' })} last />
      </DashCard>
      <DashCard>
        <CardTitle icon="info" title={say('How FastQue counts', 'FastQue कैसे गिनता है')} />
        <Text style={s.muted}>{say('Stock is valued at what you paid. Each new delivery changes a product’s average cost; selling prices never do.', 'स्टॉक का मूल्य आपकी ख़रीद लागत पर है। हर नई ख़रीद से औसत लागत बदलती है; बिक्री मूल्य से नहीं।')}</Text>
        <Text style={s.muted}>{say('The batch that expires first is used first. Expired stock is shown apart and is not offered for use or sale.', 'जो बैच पहले एक्सपायर हो, वह पहले निकलता है। एक्सपायर स्टॉक अलग दिखता है और इस्तेमाल या बिक्री में नहीं आता।')}</Text>
        <Text style={s.muted}>{owner ? say('Owners apply write-offs, corrections and counts at once. A manager’s wait for your approval.', 'मालिक के नुकसान, सुधार और गिनती तुरंत लागू होते हैं। मैनेजर के आपकी मंज़ूरी के बाद।') : say('Your write-offs, corrections and counts go to the owner for approval.', 'आपके नुकसान, सुधार और गिनती मालिक की मंज़ूरी के लिए जाते हैं।')}</Text>
      </DashCard>
    </View>
  );
}

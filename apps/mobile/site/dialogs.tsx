import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { View } from 'react-native';
import { useQuestion } from './ask';

/** window.confirm / prompt / alert of the website's pages, like the phone's browser shows them. */
export function Questions({ translate }: { translate: ((text: string, action?: boolean) => string | null) | null }) {
  const question = useQuestion();
  const [text, setText] = useState('');
  useEffect(() => { setText(question?.preset ?? ''); }, [question]);
  if (!question) return null;
  const words = (s: string) => translate?.(s, true) ?? s;
  const { kind, answer } = question;
  const no = () => answer(kind === 'confirm' ? false : kind === 'prompt' ? null : true);
  return (
    <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={no}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.box} accessibilityViewIsModal>
          <Text style={s.text}>{translate?.(question.text) ?? question.text}</Text>
          {kind === 'prompt' ? <TextInput value={text} onChangeText={setText} autoFocus style={s.input} accessibilityLabel={question.text} onSubmitEditing={() => answer(text)} /> : null}
          <View style={s.row}>
            {kind !== 'alert' ? <Pressable onPress={no} accessibilityRole="button" style={s.button}><Text style={s.label}>{words('Cancel')}</Text></Pressable> : null}
            <Pressable onPress={() => answer(kind === 'prompt' ? text : true)} accessibilityRole="button" style={s.button}><Text style={s.label}>{words('OK')}</Text></Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 28 },
  box: { backgroundColor: '#ffffff', borderRadius: 18, paddingTop: 22, paddingHorizontal: 22, paddingBottom: 10 },
  text: { fontSize: 16, lineHeight: 23, color: '#1f1f1f', fontFamily: 'WorkSans_400Regular' },
  input: { marginTop: 14, borderWidth: 1, borderColor: '#747775', borderRadius: 8, minHeight: 46, paddingHorizontal: 12, fontSize: 16, color: '#1f1f1f' },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginTop: 14 },
  button: { minHeight: 46, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  label: { fontSize: 15, color: '#0b57d0', fontFamily: 'WorkSans_600SemiBold' },
});

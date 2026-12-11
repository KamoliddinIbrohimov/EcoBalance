import { redirect } from 'next/navigation';

/** AI chatbot endi «PedResearch Lab chat»dagi AI yordamchi. */
export default function ChatbotPage() {
  redirect('/chat?chat=ai');
}

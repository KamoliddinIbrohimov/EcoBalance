import { redirect } from 'next/navigation';

/** Mavzular boshqaruvi «Darslar» sahifasiga birlashtirilgan (kartalar, qo'shish, tahrirlash). */
export default function LessonsManagePage() {
  redirect('/learning');
}

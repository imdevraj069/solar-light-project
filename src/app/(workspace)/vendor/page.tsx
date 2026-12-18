import { redirect } from 'next/navigation';

export default function VendorWorkspaceRedirect() {
  const baseUrl =
    process.env.NEXT_PUBLIC_MANAGEMENT_HUB_URL ||
    'https://ssprojectmanagementhub.vercel.app';
  redirect(`${baseUrl.replace(/\/$/, '')}/vendor/dashboard`);
}


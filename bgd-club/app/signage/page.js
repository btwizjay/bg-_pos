import SignageVideo from './SignageVideo';

export const metadata = { title: 'Signage | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The in-store signage screen opens this page and leaves it running: the video fills the screen and loops
// forever, with sound. Public, so the screen needs no sign-in. To change the video, replace
// public/signage/video.mp4 (H.264 MP4).
export default function SignagePage() {
  return <SignageVideo src="/signage/video.mp4" />;
}

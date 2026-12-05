import { Spinner } from '../components/Spinner';

export function LoadingScreen() {
  return (
    <section className="state-screen">
      <Spinner label="Подбираем стиль…" />
    </section>
  );
}

import FoodArt from "@/components/site/FoodArt";
import Mascot from "@/components/site/Mascot";

export default function EmptyState() {
  return (
    <section className="nc-empty">
      <div className="nc-empty-art" aria-hidden="true">
        <Mascot size={150} style={{ right: 70, top: 70 }} />
        <FoodArt label="Avocado" size={110} style={{ right: 200, top: 0, transform: "rotate(-14deg)" }} />
        <FoodArt label="Salmon" size={120} style={{ right: 0, top: 10, transform: "rotate(12deg)" }} />
        <FoodArt label="Oranges" size={96} style={{ right: 10, top: 170, transform: "rotate(-8deg)" }} />
        <FoodArt label="Broccoli" size={100} style={{ right: 230, top: 160, transform: "rotate(10deg)" }} />
      </div>
      <h1>
        Ask about <em>food.</em>
      </h1>
      <p>Every number has a source.</p>
    </section>
  );
}

import Mascot from "@/components/site/Mascot";

export default function LoadingState() {
  return (
    <div role="status" className="nc-loading">
      <Mascot size={72} mood="oh" />
      <p>
        Searching the records
        <span className="nc-dots" aria-hidden="true">
          <span>.</span>
          <span>.</span>
          <span>.</span>
        </span>
      </p>
    </div>
  );
}

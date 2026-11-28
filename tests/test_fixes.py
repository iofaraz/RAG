"""Regression tests for the issues fixed in the clean-up pass. No network,
Neo4j, Groq or embedding model needed."""
import asyncio
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pandas as pd
import pytest
from pydantic import ValidationError

from backend.schemas.query import QueryRequest
from backend.services import rag as rag_service
from graph import graph_retriever
from rag import rag_pipeline, retriever
from rag.build_documents import build_document
from rag.followup import resolve_followup

ROOT = Path(__file__).resolve().parents[1]
CSV = ROOT / "data" / "raw" / "food_nutrition_clean.csv"
DOCS = ROOT / "data" / "rag_documents"


# ------------------------------------------------------------ documents
@pytest.mark.skipif(not CSV.exists(), reason="dataset not present")
def test_document_builder_reproduces_existing_documents():
    df = pd.read_csv(CSV)
    sample = df.sample(300, random_state=0).to_dict("records")
    for row in sample:
        path = DOCS / f"{int(row['fdc_id'])}.txt"
        assert build_document(row) == path.read_text(encoding="utf-8"), path.name


def _doc(fdc_id=1, name="Fish, salmon, raw", protein=20.0, fat=13.4, sat=3.1, sodium=59, food_type="sr_legacy_food"):
    return build_document({
        "fdc_id": fdc_id, "food_name": name, "data_type": food_type, "source": "USDA FoodData Central",
        "protein_g": protein, "fat_g": fat, "saturated_fat_g": sat, "sodium_mg": sodium, "vitamin_b12_ug": 3.2,
    })


def test_parse_document_returns_real_id_type_and_all_nutrients():
    parsed = retriever.parse_document(_doc(fdc_id=175167))
    assert parsed["food_id"] == 175167
    assert parsed["food_type"] == "sr_legacy_food"
    assert parsed["nutrients"]["protein"] == (20.0, "g")
    assert parsed["nutrients"]["fat"] == (13.4, "g")
    assert parsed["nutrients"]["saturated_fat"] == (3.1, "g")  # not confused with "fat"
    assert parsed["nutrients"]["vitamin_b12"] == (3.2, "µg")


@pytest.mark.skipif(not DOCS.exists(), reason="documents not present")
def test_parse_document_on_real_file_matches_csv():
    df = pd.read_csv(CSV).set_index("fdc_id")
    path = next(DOCS.glob("*.txt"))
    parsed = retriever.parse_document(path.read_text(encoding="utf-8"))
    row = df.loc[parsed["food_id"]]
    assert parsed["food"] == row.food_name
    for key, (value, _) in parsed["nutrients"].items():
        column = next(n.column for n in retriever.schema.NUTRIENTS if n.key == key)
        assert value == pytest.approx(float(row[column]), rel=1e-5)


# ------------------------------------------------------------ nutrient detection
@pytest.mark.parametrize(("query", "expected"), [
    ("foods high in saturated fat", ["saturated_fat"]),
    ("foods high in fat", ["fat"]),
    ("environmental impact of food", []),        # "iron" inside a word
    ("foods rich in vitamin B-12", ["vitamin_b12"]),
    ("foods with iron and zinc", ["iron", "zinc"]),
])
def test_vector_nutrient_detection_uses_whole_word_longest_aliases(query, expected):
    assert retriever.detect_nutrients(query) == expected


def test_low_nutrient_questions_sort_ascending(monkeypatch):
    docs = [_doc(1, "A", sodium=900), _doc(2, "B", sodium=10), _doc(3, "C", sodium=300)]
    monkeypatch.setattr(retriever, "_get_model", lambda: SimpleNamespace(encode=lambda q: SimpleNamespace(tolist=lambda: [0.0])))
    monkeypatch.setattr(retriever, "_get_collection", lambda: SimpleNamespace(
        query=lambda **kw: {"documents": [docs], "distances": [[0.4, 0.6, 0.8]]}))
    low = retriever.retrieve_foods("foods low in sodium")
    high = retriever.retrieve_foods("foods high in sodium")
    assert [f["food"] for f in low] == ["B", "C", "A"]
    assert [f["food"] for f in high] == ["A", "C", "B"]
    assert low[0]["food_id"] == 2 and low[0]["unit"] == "mg"
    assert low[0]["score"] == pytest.approx(0.7)          # 1 - 0.6 / 2
    assert low[0]["nutrition"]["protein"] == 20.0


# ------------------------------------------------------------ follow-ups
@pytest.mark.parametrize(("history", "question", "expected"), [
    (["Which foods are rich in calcium?"], "What about iron?", "Which foods are rich in iron?"),
    (["How much protein does salmon contain?"], "And chicken?", "How much protein does chicken contain?"),
    (["Compare salmon and chicken"], "what about tofu?", "Compare salmon and chicken and tofu"),
    (["Foods high in vitamin B-12"], "how about folate", "Foods high in folate"),
    (["Which foods are rich in calcium?"], "Which foods have fiber?", "Which foods have fiber?"),
    (["Which foods are rich in calcium?"], "And which foods have the most fiber?", "And which foods have the most fiber?"),
    ([], "What about iron?", "What about iron?"),
    (["What foods are rich in calcium?"], "What about vegetables?", "What about vegetables?"),
])
def test_follow_up_resolution(history, question, expected):
    assert resolve_followup(question, history) == expected


# ------------------------------------------------------------ pipeline
def _vector_hit(fdc_id=175167, name="Fish, salmon, raw"):
    return {
        "food": name, "food_id": fdc_id, "food_type": "sr_legacy_food", "source": "USDA FoodData Central",
        "nutrient": "protein", "nutrient_label": "Protein", "value": 20.0, "unit": "g",
        "nutrition": {"protein": 20.0, "fat": 13.4}, "score": 0.71, "document": _doc(fdc_id, name),
    }


def _unavailable_graph(_query):
    raise graph_retriever.GraphUnavailable("down")


def test_vector_sources_keep_real_ids_and_full_nutrition_when_graph_is_down(monkeypatch):
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda _q: [_vector_hit()])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", _unavailable_graph)
    monkeypatch.setattr(rag_pipeline, "generate_answer", AsyncMock(return_value="Salmon has 20 g protein."))

    response = asyncio.run(rag_service.answer_query("Which fish is high in protein?"))

    assert response["answer_source"] == "llm"
    assert response["sources"][0]["food_id"] == 175167
    assert response["sources"][0]["nutrition"] == {"protein": 20.0, "fat": 13.4}
    assert response["sources"][0]["detail"] == "20 g Protein (per 100 g)"
    assert response["sources"][0]["score"] == 0.71
    assert rag_service.WARNING_GRAPH_UNAVAILABLE in response["warnings"]


def test_vector_sources_are_used_when_graph_matches_nothing(monkeypatch):
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda _q: [_vector_hit()])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", lambda _q: {
        "intent": "food_nutrients", "confidence": "none", "results": [], "entities": {"foods": []}, "notes": []})
    monkeypatch.setattr(rag_pipeline, "generate_answer", AsyncMock(return_value="Salmon has 20 g protein."))

    result = asyncio.run(rag_pipeline.answer_question("What nutrients does grilled salmon have?"))
    assert [s["food_id"] for s in result["sources"]] == [175167]


def test_fallback_answer_is_labelled_and_warned(monkeypatch):
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda _q: [_vector_hit()])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", _unavailable_graph)
    monkeypatch.setattr(rag_pipeline, "generate_answer", AsyncMock(return_value="Salmon has 31 g protein."))

    response = asyncio.run(rag_service.answer_query("Which fish is high in protein?"))
    assert response["answer_source"] == "retrieved_facts"
    assert "Fish, salmon, raw: 20 g Protein (per 100 g)" in response["answer"]
    assert rag_service.WARNING_FACTS_FALLBACK in response["warnings"]


def test_structured_answers_are_labelled_database(monkeypatch):
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda _q: [])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", lambda _q: {
        "intent": "nutrient_foods", "query": "foods high in iron", "entities": {"nutrients": ["iron"]},
        "results": [{"fdc_id": 1, "food": "Spinach, raw", "nutrient": "Iron", "nutrient_key": "iron",
                     "amount": 2.71, "unit": "mg", "basis": "per 100 g"}], "notes": []})
    generate = AsyncMock()
    monkeypatch.setattr(rag_pipeline, "generate_answer", generate)
    result = asyncio.run(rag_pipeline.answer_question("foods high in iron"))
    assert result["answer_source"] == "database" and generate.await_count == 0


def test_follow_up_is_resolved_before_retrieval_and_reported(monkeypatch):
    seen = []
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda q: seen.append(q) or [])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", lambda q: {"intent": "unknown", "results": [], "notes": []})
    response = asyncio.run(rag_service.answer_query("What about iron?", ["Which foods are rich in calcium?"]))
    assert seen == ["Which foods are rich in iron?"]
    assert response["resolved_query"] == "Which foods are rich in iron?"
    assert response["answer_source"] == "none"


def test_graph_context_given_to_llm_is_readable_text(monkeypatch):
    graph = {"intent": "category_foods", "results": [
        {"fdc_id": 1, "food": "Fish, salmon, raw", "category": "Finfish and Shellfish Products",
         "category_source": "usda_sr_food_group", "relationship": "BELONGS_TO"}]}
    generate = AsyncMock(return_value="Salmon is in Finfish and Shellfish Products.")
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda _q: [])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", lambda _q: graph)
    monkeypatch.setattr(rag_pipeline, "generate_answer", generate)
    result = asyncio.run(rag_pipeline.answer_question("Which foods are in the fish category?"))
    prompt = generate.await_args.args[0]
    assert "- Fish, salmon, raw belongs to category 'Finfish and Shellfish Products'" in prompt
    assert "{'fdc_id'" not in prompt
    assert result["sources"][0]["detail"] == "Category: Finfish and Shellfish Products"


def test_format_for_llm_tolerates_partial_rows():
    text = graph_retriever.format_for_llm({"results": [{"food": "Tofu", "amount": 17.3}]})
    assert "Tofu: 17.3 per 100 g" in text


# ------------------------------------------------------------ API input
def test_blank_query_is_rejected_and_history_is_trimmed():
    with pytest.raises(ValidationError):
        QueryRequest(query="   ")
    request = QueryRequest(query="  What about   iron? ", history=["", *[f"q{i}" for i in range(8)]])
    assert request.query == "What about iron?"
    assert request.history == ["q3", "q4", "q5", "q6", "q7"]


# ------------------------------------------------------------ graph connection
def test_graph_connection_failure_backs_off(monkeypatch):
    calls = []

    class Broken:
        def __init__(self):
            calls.append(1)
            raise RuntimeError("no neo4j")

    graph_retriever.close_graph()
    monkeypatch.setattr(graph_retriever, "GraphRetriever", Broken)
    for _ in range(3):
        with pytest.raises(graph_retriever.GraphUnavailable):
            graph_retriever.retrieve_from_graph("foods high in iron")
    assert len(calls) == 1          # later calls skip the connection attempt
    graph_retriever.close_graph()   # resets the back-off


def test_food_category_is_answered_from_the_graph_without_the_llm(monkeypatch):
    graph = {"intent": "food_category", "notes": [], "results": [
        {"fdc_id": 170379, "food": "Broccoli, raw", "category": "Vegetables and Vegetable Products",
         "category_source": "usda_sr_food_group", "relationship": "BELONGS_TO"}]}
    generate = AsyncMock()
    monkeypatch.setattr(rag_pipeline, "retrieve_foods", lambda _q: [])
    monkeypatch.setattr(rag_pipeline, "retrieve_from_graph", lambda _q: graph)
    monkeypatch.setattr(rag_pipeline, "generate_answer", generate)
    result = asyncio.run(rag_pipeline.answer_question("What category does broccoli belong to?"))
    assert result["answer_source"] == "database" and generate.await_count == 0
    assert "| Broccoli, raw | Vegetables and Vegetable Products | USDA SR food group |" in result["answer"]


def test_comparison_amounts_are_rounded_for_display():
    answer = rag_pipeline._structured_answer({
        "intent": "food_comparison", "query": "Compare salmon and chicken", "notes": [],
        "entities": {"nutrients": ["protein"], "foods": [
            {"fdc_id": 1, "name": "Fish, salmon, raw"}, {"fdc_id": 2, "name": "Chicken, ground, raw"}]},
        "results": [
            {"fdc_id": 1, "food": "Fish, salmon, raw", "nutrient_key": "protein", "nutrient": "Protein", "amount": 22.3, "unit": "g"},
            {"fdc_id": 2, "food": "Chicken, ground, raw", "nutrient_key": "protein", "nutrient": "Protein", "amount": 18.4062, "unit": "g"},
        ]})
    assert "18.41 g" in answer and "3.89 g more protein" in answer
    assert "18.4062" not in answer


def test_map_locate_places_question_among_nearest_foods(monkeypatch, tmp_path):
    from rag import embedding_map

    coords = tmp_path / "coords.json"
    coords.write_text('{"1": [100, 100], "2": [300, 100], "3": [900, 900]}')
    monkeypatch.setattr(embedding_map, "COORDS_PATH", coords)
    monkeypatch.setattr(embedding_map, "_coords", None)
    monkeypatch.setattr(embedding_map, "_get_model", lambda: SimpleNamespace(encode=lambda q: SimpleNamespace(tolist=lambda: [0.0])))
    monkeypatch.setattr(embedding_map, "_get_collection", lambda: SimpleNamespace(query=lambda **kw: {
        "ids": [["1", "2", "3"]],
        "documents": [[_doc(1, "A"), _doc(2, "B"), _doc(3, "C")]],
        "distances": [[0.2, 0.2, 1.6]],          # similarities 0.9, 0.9, 0.2
    }))
    placed = embedding_map.locate("anything")
    assert [n["name"] for n in placed["neighbours"]] == ["A", "B", "C"]
    assert 195 < placed["x"] < 210 and placed["y"] < 110      # between A and B; C barely counts

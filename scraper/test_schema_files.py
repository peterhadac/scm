"""Validate repository data files and the schemas that describe them."""

import json
from pathlib import Path

import jsonschema
import yaml

import storage
from normalize import _UniqueKeyLoader

ROOT = Path(__file__).resolve().parent.parent
YAML_SCHEMAS = (
    ROOT / "roasters.schema.yaml",
    ROOT / "other-roasters.schema.yaml",
    ROOT / "data" / "products.schema.yaml",
    ROOT / "data" / "coffee_origins.schema.yaml",
    ROOT / "data" / "scrape_status.schema.yaml",
)


def read_yaml(path):
    return yaml.load(path.read_text(encoding="utf-8"), _UniqueKeyLoader)


def test_json_schemas_are_valid():
    for path in YAML_SCHEMAS:
        jsonschema.Draft202012Validator.check_schema(read_yaml(path))

    lighthouse_schema = json.loads((ROOT / ".lighthouserc.schema.json").read_text(encoding="utf-8"))
    jsonschema.Draft202012Validator.check_schema(lighthouse_schema)


def test_repository_yaml_data_matches_schemas():
    documents = (
        (ROOT / "roasters.yaml", read_yaml(ROOT / "roasters.yaml"), read_yaml(ROOT / "roasters.schema.yaml")),
        (
            ROOT / "other-roasters.yaml",
            read_yaml(ROOT / "other-roasters.yaml"),
            read_yaml(ROOT / "other-roasters.schema.yaml"),
        ),
        (
            ROOT / "data" / "products.yaml",
            storage.load_products(),
            read_yaml(ROOT / "data" / "products.schema.yaml"),
        ),
        (
            ROOT / "data" / "coffee_origins.yaml",
            read_yaml(ROOT / "data" / "coffee_origins.yaml"),
            read_yaml(ROOT / "data" / "coffee_origins.schema.yaml"),
        ),
        (
            ROOT / "data" / "scrape_status.yaml",
            storage.load_scrape_status(),
            read_yaml(ROOT / "data" / "scrape_status.schema.yaml"),
        ),
    )
    for path, document, schema in documents:
        try:
            jsonschema.validate(document, schema, format_checker=jsonschema.FormatChecker())
        except jsonschema.ValidationError as error:
            raise AssertionError(f"{path.relative_to(ROOT)} does not match its schema: {error.message}") from error


def test_repository_json_config_is_valid_and_lighthouse_matches_schema():
    json_files = (
        ROOT / ".claude" / "settings.json",
        ROOT / ".lighthouserc.json",
        ROOT / ".vscode" / "settings.json",
        ROOT / "components.json",
        ROOT / "package.json",
        ROOT / "tsconfig.json",
    )
    for path in json_files:
        json.loads(path.read_text(encoding="utf-8"))

    config = json.loads((ROOT / ".lighthouserc.json").read_text(encoding="utf-8"))
    schema = json.loads((ROOT / ".lighthouserc.schema.json").read_text(encoding="utf-8"))
    jsonschema.validate(config, schema, format_checker=jsonschema.FormatChecker())


def test_a_sizes_selector_needs_price_and_weight():
    selectors = read_yaml(ROOT / "roasters.schema.yaml")["$defs"]["roaster"]["properties"]["selectors"]
    accepts = jsonschema.Draft202012Validator(selectors).is_valid
    assert accepts({"sizes": "button", "price": ".p", "weight": ".w"})
    assert not accepts({"sizes": "button", "price": ".p"})

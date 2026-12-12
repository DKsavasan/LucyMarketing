"""The graph model: every label and edge type the service may write, and the versioned migrations that set a graph up.

Labels and edge types are the only text ever placed inside a query, and they only come from these two enums.
Values always travel as query parameters, so no user text can change a query.

TuringDB fixes a property's type the first time it is written. To stay clear of type clashes every node and edge uses the
same few properties, and everything else lives in one map property, `data`, which Cypher can still read: `a.data.hookType`.
"""

from dataclasses import dataclass
from enum import StrEnum


class Label(StrEnum):
    BRAND = "Brand"
    CAMPAIGN = "Campaign"
    AUDIENCE_GROUP = "AudienceGroup"
    CONCEPT = "Concept"
    AD = "Ad"
    PLATFORM_AD = "PlatformAd"
    PLATFORM = "Platform"
    ASSET = "Asset"
    MODEL = "Model"
    PROMPT_TEMPLATE = "PromptTemplate"
    FRAMEWORK = "Framework"
    REFERENCE = "Reference"
    FACT = "Fact"
    PHRASE = "Phrase"
    OBJECTION = "Objection"
    HOOK = "Hook"
    FORMAT = "Format"
    STYLE = "Style"
    BROX_RUN = "BroxRun"
    JUDGE_SCORE = "JudgeScore"
    JUDGE_GRADE = "JudgeGrade"
    OUTCOME = "Outcome"
    INSIGHT = "Insight"
    EDIT = "Edit"
    MEMORY_WRITE = "MemoryWrite"
    SCHEMA_MIGRATION = "SchemaMigration"
    WORKSPACE = "Workspace"


class Edge(StrEnum):
    FOR = "FOR"
    """Campaign to Brand, JudgeScore to AudienceGroup"""
    HAS_GROUP = "HAS_GROUP"
    PART_OF = "PART_OF"
    IN_GROUP = "IN_GROUP"
    FROM_CONCEPT = "FROM_CONCEPT"
    FOLLOWS = "FOLLOWS"
    INSPIRED_BY = "INSPIRED_BY"
    USES_FACT = "USES_FACT"
    USES_PHRASE = "USES_PHRASE"
    ANSWERS = "ANSWERS"
    USES = "USES"
    """Ad to Hook, Format and Style"""
    USED_PROMPT = "USED_PROMPT"
    MADE_FROM = "MADE_FROM"
    PRODUCED_BY = "PRODUCED_BY"
    BASED_ON = "BASED_ON"
    PUBLISHED_AS = "PUBLISHED_AS"
    ON = "ON"
    TESTED = "TESTED"
    GAVE = "GAVE"
    JUDGED = "JUDGED"
    RAISED = "RAISED"
    SCORED = "SCORED"
    ABOUT = "ABOUT"
    SUPPORTED_BY = "SUPPORTED_BY"
    HAS_EDIT = "HAS_EDIT"
    GRADES = "GRADES"
    RECORDED = "RECORDED"


NODE_PROPERTIES = ("id", "workspaceId", "source", "title", "createdAt", "data")
EDGE_PROPERTIES = ("workspaceId", "source", "data")


@dataclass(frozen=True)
class Migration:
    """`statements` run in order inside one change. The applied id is recorded in the same change as a SchemaMigration node."""

    id: str
    summary: str
    statements: tuple[str, ...] = ()


MIGRATIONS: tuple[Migration, ...] = (Migration("0001_paid_ads_model", "Nodes and edges for paid ad memory, one map property for details"),)

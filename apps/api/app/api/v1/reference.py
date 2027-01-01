import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import String, bindparam, delete, func, or_, select, text, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_permission
from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.db.session import current_workspace_id, get_db
from app.models.asset import Asset, AssetMaintenance, AssetRepair, AssetTypeTemplate
from app.models.employee import Employee
from app.models.reference import LAYER, LAYERED_KINDS, REFERENCE_KINDS, ReferenceItem
from app.services.audit import log_audit

router = APIRouter(prefix="/reference", tags=["reference"])
DB = Depends(get_db, scope="function")


# What a vendor does; a vendor can have several (e.g. seller and distributor).
VENDOR_ROLES = ("seller", "distributor", "repair_shop", "service_center", "manufacturer", "other")
SPEC_KIND = re.compile(r"spec:[A-Za-z][A-Za-z0-9_]{0,24}")


class ItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sort_order: int | None = None
    # vendor: roles, contact_person, phone, email; asset_type: useful_life_months
    meta: dict | None = None
    parent_id: int | None = Field(default=None, description="Locations and regions: the value this one is inside. Only used when adding.")


class BulkIn(BaseModel):
    names: list[str] = Field(min_length=1, max_length=2000)
    parent_id: int | None = None


class MoveIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=2000)
    parent_id: int | None = Field(default=None, description="None: to the top level")
    before_id: int | None = Field(default=None, description="Put them right before this value of that place; null: at its end. Left out: keep the order of what is there already.")


class DuplicateIn(BaseModel):
    id: int


class IdsIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=2000)


class SpecFieldsIn(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=200)


async def _uses(db: AsyncSession, col, names: set[str]) -> dict[str, int]:
    """How many rows hold each value (lower case), in one query."""
    value = func.lower(col)
    return dict((await db.execute(select(value, func.count()).where(value.in_(names)).group_by(value))).tuples().all())


async def _used(db: AsyncSession, kind: str, names: list[str]) -> tuple[dict[str, int], dict[str, int], str]:
    """Rows using each value (lower case): assets, others, and what the others are.
    Deleted assets count too, so restoring one never leaves it pointing at a missing value."""
    low = {n.lower() for n in names}
    assets: dict[str, int] = {}
    others: dict[str, int] = {}
    other = ""
    columns = {"asset_type": Asset.asset_type, "brand": Asset.brand, "location": Asset.location, "vendor": Asset.supplier,
               "write_off_reason": Asset.write_off_reason}
    if kind in columns:
        assets = await _uses(db, columns[kind], low)
    if kind == "vendor":
        others, other = await _uses(db, AssetRepair.vendor, low), "repairs"
    elif kind == "region":
        region = func.jsonb_array_elements_text(Employee.regions).table_valued("value").lateral()
        value = func.lower(region.c.value)
        rows = await db.execute(select(value, func.count()).select_from(Employee).join(region, true()).where(value.in_(low)).group_by(value))
        others, other = dict(rows.tuples().all()), "employees"
    elif kind.startswith("spec:"):
        assets = await _uses(db, Asset.specs[kind[5:]].astext, low)
        if kind == "spec:os":
            others, other = await _uses(db, AssetMaintenance.operating_system, low), "maintenance checks"
    return assets, others, other


async def usage(db: AsyncSession, kind: str, names: list[str]) -> dict[str, str]:
    """Where list values are still used, e.g. {"dell": "3 assets"}; values that are free to delete are left out."""
    assets, others, other = await _used(db, kind, names)
    out = {}
    for n in {n.lower() for n in names}:
        parts = [f"{assets[n]} asset{'s' if assets[n] != 1 else ''}"] if assets.get(n) else []
        if others.get(n):
            parts.append(f"{others[n]} {other}")
        if parts:
            out[n] = " and ".join(parts)
    return out


class _Tree:
    """One list with its layers. Flat lists are a tree with one layer."""
    MAX_LAYERS = 8

    def __init__(self, kind: str, items: list[ReferenceItem]) -> None:
        self.kind = kind
        self.items = {i.id: i for i in items}
        self.children: dict[int | None, list[ReferenceItem]] = {}
        for i in sorted(items, key=lambda i: (i.sort_order, i.name.lower())):
            self.children.setdefault(i.parent_id, []).append(i)

    @classmethod
    async def load(cls, db: AsyncSession, kind: str) -> "_Tree":
        return cls(kind, list((await db.execute(select(ReferenceItem).where(ReferenceItem.kind == kind))).scalars()))

    def path(self, item: ReferenceItem) -> str:
        names = [item.name]
        while item.parent_id is not None:
            item = self.items[item.parent_id]
            names.append(item.name)
        return LAYER.join(reversed(names))

    def walk(self, parent_id: int | None = None) -> list[ReferenceItem]:
        """Everything inside, each value followed by what is inside it."""
        return [x for i in self.children.get(parent_id, []) for x in (i, *self.walk(i.id))]

    def parent(self, parent_id: int | None) -> ReferenceItem | None:
        if parent_id is None:
            return None
        if self.kind not in LAYERED_KINDS or parent_id not in self.items:
            raise ValidationException("Choose where to put it from the same list" if self.kind in LAYERED_KINDS else "This list has no layers")
        return self.items[parent_id]

    def named(self, parent_id: int | None, name: str) -> ReferenceItem | None:
        return next((i for i in self.children.get(parent_id, []) if i.name.lower() == name.lower()), None)

    def free_name(self, parent_id: int | None, name: str) -> str:
        """The next free name beside it: "Drawer 1" gives "Drawer 2", "IT Cabinet" gives "IT Cabinet 2"."""
        numbered = re.fullmatch(r"(.*\D)(\d{1,6})", name)
        stem, n = (numbered[1], int(numbered[2])) if numbered else (f"{name} ", 1)
        taken = {i.name.lower() for i in self.children.get(parent_id, [])}
        while True:
            n += 1
            new = f"{stem[:200 - len(str(n))]}{n}"
            if new.lower() not in taken:
                return new

    def place(self, items: list[ReferenceItem], parent_id: int | None, before_id: int | None) -> None:
        """Put these values of one place, in this order, before another one there (None: at the end)."""
        rest = [i for i in self.children.get(parent_id, []) if i not in items]
        at = next((n for n, i in enumerate(rest) if i.id == before_id), len(rest))
        self.children[parent_id] = [*rest[:at], *items, *rest[at:]]
        for n, i in enumerate(self.children[parent_id]):
            if i.sort_order != n:
                i.sort_order = n

    def split(self, name: str) -> list[str]:
        """"Head Office > IT Cabinet" is two layers."""
        parts = name.split(LAYER.strip()) if self.kind in LAYERED_KINDS else [name]
        return [p.strip()[:200] for p in parts if p.strip()]

    async def add(self, db: AsyncSession, name: str, parent_id: int | None, meta: dict | None = None,
                  sort_order: int | None = None) -> tuple[ReferenceItem | None, bool]:
        """Add a value and any layer above it that is missing. False: it was there already."""
        item, new = self.parent(parent_id), False
        parts = self.split(name)
        for n, part in enumerate(parts):
            at = item.id if item else None
            found = self.named(at, part)
            if new := found is None:
                last = n == len(parts) - 1
                siblings = self.children.setdefault(at, [])
                found = ReferenceItem(kind=self.kind, name=part, parent_id=at, meta=(meta if last else None) or {},
                                      sort_order=sort_order if last and sort_order is not None else max((i.sort_order for i in siblings), default=-1) + 1)
                db.add(found)
                siblings.append(found)
                if self.kind in LAYERED_KINDS:
                    await db.flush()
                    self.items[found.id] = found
                    self.check(found)
            item = found
        return item, new

    def check(self, item: ReferenceItem) -> None:
        path = self.path(item)
        if path.count(LAYER) >= self.MAX_LAYERS or len(path) > 500:
            raise ValidationException(f"That is too deep: use up to {self.MAX_LAYERS} layers and 500 characters in all")


async def _follow(db: AsyncSession, kind: str, old: str, new: str) -> None:
    """A place or region has a new path: assets and employees that use it, or something inside it, follow."""
    if kind == "location":
        await db.execute(update(Asset).where(or_(func.lower(Asset.location) == old.lower(),
                                                 func.lower(Asset.location).startswith((old + LAYER).lower(), autoescape=True)))
                         .values(location=func.concat(new, func.substr(Asset.location, len(old) + 1))).execution_options(synchronize_session=False))
    elif kind == "region":
        hit = "(lower(v) = lower(:old) OR left(lower(v), length(:old) + 3) = lower(:old) || ' > ')"
        await db.execute(text(
            f"UPDATE employees SET regions = (SELECT jsonb_agg(CASE WHEN {hit} THEN :new || substr(v, length(:old) + 1) ELSE v END ORDER BY n) "  # nosec B608 (constants only)
            "FROM jsonb_array_elements_text(regions) WITH ORDINALITY AS t(v, n)) "
            f"WHERE workspace_id = :ws AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(regions) AS t(v) WHERE {hit})")
            .bindparams(bindparam("old", type_=String), bindparam("new", type_=String)), {"old": old, "new": new, "ws": current_workspace_id(db)})


async def _delete_items(db: AsyncSession, kind: str, items: list[ReferenceItem], user_id: int) -> None:
    tree = await _Tree.load(db, kind)
    items = list({x.id: x for i in items for x in (i, *tree.walk(i.id))}.values())  # with everything inside them
    names = {i.id: tree.path(i) for i in items}
    used = await usage(db, kind, list(names.values()))
    blocked = [f"{n} ({used[n.lower()]})" for n in names.values() if n.lower() in used]
    if blocked:
        shown = "; ".join(blocked[:5]) + (f"; and {len(blocked) - 5} more" if len(blocked) > 5 else "")
        raise ConflictException(f"Still in use, so nothing was deleted: {shown}. Change those first.")
    await db.execute(delete(ReferenceItem).where(ReferenceItem.id.in_(names)))
    await log_audit(db, "reference.delete", "settings", items[0].id if len(items) == 1 else None,
                    f"{kind}: {', '.join(names.values())[:500]}", user_id=user_id)


def _clean_meta(kind: str, meta: dict | None) -> dict | None:
    if meta is None:
        return None
    meta = dict(meta)
    if kind == "vendor" and "roles" in meta:
        roles = meta["roles"] or []
        if not isinstance(roles, list) or any(r not in VENDOR_ROLES for r in roles):
            raise ValidationException(f"Vendor roles must be among: {', '.join(VENDOR_ROLES)}")
        meta["roles"] = list(dict.fromkeys(roles))
    if kind == "asset_type" and meta.get("useful_life_months") is not None:
        months = meta["useful_life_months"]
        if not isinstance(months, int) or not 1 <= months <= 600:
            raise ValidationException("Useful life must be between 1 and 600 months")
    return meta


def _out(r: ReferenceItem, path: str | None = None) -> dict:
    """`path` is what assets and employees store: the name with the layers above it."""
    return {"id": r.id, "kind": r.kind, "name": r.name, "path": path or r.name, "parent_id": r.parent_id, "sort_order": r.sort_order, "meta": r.meta}


def _kind(kind: str) -> str:
    """The fixed lists, plus one value list per spec field ("spec:cpu", "spec:ram"...)."""
    if kind not in REFERENCE_KINDS and not SPEC_KIND.fullmatch(kind):
        raise ValidationException(f"Unknown list. Use one of: {', '.join(REFERENCE_KINDS)} or spec:<field>")
    return kind


@router.get("")
async def all_lists(db: AsyncSession = DB, user=Depends(get_current_user)):
    """Every lookup list in one round trip (forms load this once and cache it)."""
    rows = (await db.execute(select(ReferenceItem).order_by(ReferenceItem.kind, ReferenceItem.sort_order, ReferenceItem.name))).scalars().all()
    out: dict[str, list] = {k: [] for k in REFERENCE_KINDS}
    for r in rows:
        if r.kind not in LAYERED_KINDS:
            out.setdefault(r.kind, []).append(_out(r))
    for kind in LAYERED_KINDS:
        tree = _Tree(kind, [r for r in rows if r.kind == kind])
        out[kind] = [_out(i, tree.path(i)) for i in tree.walk()]
    return out


@router.get("/{kind}/usage")
async def list_usage(kind: str, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))) -> dict[str, dict[str, int]]:
    """How often each value is used, by lower-case path: {"head office": {"assets": 3}}. Unused values are left out.
    A place or region does not count what is inside it."""
    tree = await _Tree.load(db, _kind(kind))
    names = [tree.path(i) for i in tree.items.values()]
    assets, others, other = await _used(db, kind, names) if names else ({}, {}, "")
    out: dict[str, dict[str, int]] = {n: {"assets": c} for n, c in assets.items()}
    for n, c in others.items():
        out.setdefault(n, {})[other] = c
    return out


@router.post("/{kind}", status_code=201)
async def add_item(kind: str, data: ItemIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    _kind(kind)
    tree = await _Tree.load(db, kind)
    item, new = await tree.add(db, data.name.strip(), data.parent_id, _clean_meta(kind, data.meta), data.sort_order)
    if item is None:
        raise ValidationException("Enter a name")
    path = tree.path(item)
    if not new:
        raise ConflictException(f"'{path}' already exists")
    await db.flush()
    await log_audit(db, "reference.create", "settings", item.id, f"{kind}: {path}", user_id=user.id)
    return _out(item, path)


@router.post("/spec-fields/delete", status_code=204)
async def delete_spec_fields(data: SpecFieldsIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    """Remove spec fields everywhere (templates and their value lists). Refused while any asset has a value for one."""
    keys = list(dict.fromkeys(data.keys))
    for k in keys:
        _kind(f"spec:{k}")
    filled = (await db.execute(select(*[func.count().filter(func.coalesce(Asset.specs[k].astext, "") != "") for k in keys])
                               .select_from(Asset))).one()
    blocked = [f"{k} ({n} asset{'s' if n != 1 else ''})" for k, n in zip(keys, filled) if n]
    if blocked:
        raise ConflictException(f"Still filled in on assets, so nothing was deleted: {'; '.join(blocked)}. Clear those values first.")
    for t in (await db.execute(select(AssetTypeTemplate))).scalars():
        if any(k in t.attributes for k in keys):
            t.attributes = [a for a in t.attributes if a not in keys]
    for item in (await db.execute(select(ReferenceItem).where(ReferenceItem.kind.in_([f"spec:{k}" for k in keys])))).scalars():
        await db.delete(item)
    await log_audit(db, "reference.delete", "settings", None, f"spec fields: {', '.join(keys)}", user_id=user.id)


@router.post("/{kind}/bulk-delete", status_code=204)
async def delete_many(kind: str, data: IdsIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    items = list((await db.execute(select(ReferenceItem).where(ReferenceItem.kind == _kind(kind), ReferenceItem.id.in_(data.ids)))).scalars())
    if not items:
        raise NotFoundException("Nothing to delete")
    await _delete_items(db, kind, items, user.id)


@router.post("/{kind}/bulk", status_code=201)
async def add_many(kind: str, data: BulkIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    """Add several values at once (e.g. suggested spec values); existing names are skipped.
    In locations and regions "Head Office > IT Cabinet" adds both layers."""
    _kind(kind)
    tree = await _Tree.load(db, kind)
    added = 0
    for raw in data.names:
        added += (await tree.add(db, (raw or "").strip(), data.parent_id))[1]
    await db.flush()
    if added:
        await log_audit(db, "reference.create", "settings", None, f"{kind}: {added} values", user_id=user.id)
    return {"added": added}


@router.post("/{kind}/move")
async def move_items(kind: str, data: MoveIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    """Put locations or regions, with everything inside them, inside another one. What uses them follows.
    With `before_id` they also go to that position, so the same call changes the order inside one place."""
    if _kind(kind) not in LAYERED_KINDS:
        raise ValidationException("This list has no layers")
    tree = await _Tree.load(db, kind)
    target = tree.parent(data.parent_id)
    above, at = set(), target
    while at is not None:
        above.add(at.id)
        at = tree.items.get(at.parent_id)
    chosen = [i for i in tree.walk() if i.id in set(data.ids)]
    if not chosen:
        raise NotFoundException("Nothing to move")
    if above & {i.id for i in chosen}:
        raise ValidationException("A place can't be moved inside itself")
    ordering = "before_id" in data.model_fields_set
    if data.before_id is not None and (data.before_id not in tree.items or tree.items[data.before_id].parent_id != data.parent_id):
        raise ValidationException("The list has changed. Reload and try again.")
    inside = {x.id for i in chosen for x in tree.walk(i.id)}
    chosen = [i for i in chosen if i.id not in inside]  # the rest goes along with the one it is inside
    if ordering and data.before_id in {i.id for i in chosen}:
        raise ValidationException("The list has changed. Reload and try again.")
    moved = []
    for item in chosen:
        if item.parent_id == data.parent_id:
            continue
        if tree.named(data.parent_id, item.name):
            raise ConflictException(f"'{item.name}' already exists there")
        old = tree.path(item)
        tree.children[item.parent_id].remove(item)
        siblings = tree.children.setdefault(data.parent_id, [])
        item.parent_id, item.sort_order = data.parent_id, max((i.sort_order for i in siblings), default=-1) + 1
        siblings.append(item)
        for x in (item, *tree.walk(item.id)):
            tree.check(x)
        await _follow(db, kind, old, tree.path(item))
        moved.append(item.name)
    if ordering:
        tree.place(chosen, data.parent_id, data.before_id)
    if moved:
        await log_audit(db, "reference.update", "settings", None, f"{kind}: {', '.join(moved)[:400]} moved to {tree.path(target) if target else 'the top level'}", user_id=user.id)
    elif ordering:
        await log_audit(db, "reference.update", "settings", None, f"{kind}: order changed in {tree.path(target) if target else 'the top level'}", user_id=user.id)
    return {"moved": len(moved)}


@router.post("/{kind}/duplicate", status_code=201)
async def duplicate_item(kind: str, data: DuplicateIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    """Copy a location or region, with everything inside it, right below itself. Assets and employees stay where they are."""
    if _kind(kind) not in LAYERED_KINDS:
        raise ValidationException("This list has no layers")
    tree = await _Tree.load(db, kind)
    source = tree.items.get(data.id)
    if source is None:
        raise NotFoundException("Item not found")
    beside = tree.children[source.parent_id]
    after = next((i.id for i in beside[beside.index(source) + 1:]), None)
    copy = ReferenceItem(kind=kind, name=tree.free_name(source.parent_id, source.name), parent_id=source.parent_id, meta=dict(source.meta or {}), sort_order=0)
    made, layer = [copy], [(source, copy)]
    while layer:  # one layer at a time: the next one needs the numbers of this one
        db.add_all([new for _, new in layer])
        await db.flush()
        layer = [(kid, ReferenceItem(kind=kind, name=kid.name, parent_id=new.id, meta=dict(kid.meta or {}), sort_order=kid.sort_order))
                 for old, new in layer for kid in tree.children.get(old.id, [])]
        made += [new for _, new in layer]
    for new in made:
        tree.items[new.id] = new
        if new is not copy:
            tree.children.setdefault(new.parent_id, []).append(new)
    for new in made:
        tree.check(new)
    tree.place([copy], source.parent_id, after)
    path = tree.path(copy)
    await log_audit(db, "reference.create", "settings", copy.id, f"{kind}: {path} copied from {tree.path(source)}"[:500], user_id=user.id)
    return _out(copy, path)


@router.put("/{kind}/{item_id}")
async def update_item(kind: str, item_id: int, data: ItemIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    item = await db.get(ReferenceItem, item_id)
    if item is None or item.kind != _kind(kind):
        raise NotFoundException("Item not found")
    tree = await _Tree.load(db, kind)
    old, name = tree.path(item), data.name.strip()
    if kind in LAYERED_KINDS and LAYER.strip() in name:
        raise ValidationException("A name can't contain '>'. Use Move to put it inside another one.")
    if (same := tree.named(item.parent_id, name)) and same is not item:
        raise ConflictException(f"'{name}' already exists")
    item.name = name
    path = tree.path(item)
    if kind in LAYERED_KINDS and path != old:
        for x in (item, *tree.walk(item.id)):
            tree.check(x)
        await _follow(db, kind, old, path)
    if data.sort_order is not None:
        item.sort_order = data.sort_order
    if data.meta is not None:
        item.meta = _clean_meta(kind, data.meta)
    await log_audit(db, "reference.update", "settings", item.id, f"{kind}: {path}", old_values={"name": old}, user_id=user.id)
    return _out(item, path)


@router.delete("/{kind}/{item_id}", status_code=204)
async def delete_item(kind: str, item_id: int, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    item = await db.get(ReferenceItem, item_id)
    if item is None or item.kind != _kind(kind):
        raise NotFoundException("Item not found")
    await _delete_items(db, kind, [item], user.id)

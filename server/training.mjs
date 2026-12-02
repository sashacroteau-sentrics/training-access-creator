import {idOf, normalize, fail, courseDiff} from "./lms.mjs";

// A new group has no current assignments. Its picker only needs the saved mappings.
export function configuredCourseChoices(mappings) {
  const courses = new Map();
  for (const {code, name, product} of mappings) {
    const key = normalize(code);
    if (!courses.has(key)) courses.set(key, {code, name, products:[]});
    const {products} = courses.get(key);
    if (!products.includes(product)) products.push(product);
  }
  return {current:[], available:[...courses.values()], unavailable:[]};
}

export function trainingOptions(assignments, mappings, catalog) {
  const byId = new Map(catalog.map(course => [idOf(course,"course"), course]));
  const byCode = new Map();
  for (const course of catalog) {
    const code = normalize(course.code);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(course);
  }
  const mapped = new Map();
  const unavailable = [];
  for (const row of mappings) {
    const hits = byCode.get(normalize(row.code)) ?? [];
    if (hits.length !== 1) {
      unavailable.push({product:row.product, name:row.name, code:row.code});
      continue;
    }
    const course = hits[0], id = idOf(course,"course");
    if (!mapped.has(id)) mapped.set(id, {
      id, code:row.code, name:course.name || row.name, products:[],
      active:!["inactive","archived"].includes(course.status) && course.is_active !== false
    });
    const entry = mapped.get(id);
    if (!entry.products.includes(row.product)) entry.products.push(row.product);
    if (!entry.active) unavailable.push({product:row.product, name:entry.name, code:row.code});
  }
  const current = assignments.map(({id,name,code}) => {
    const course = byId.get(id);
    return {id, name:name || course?.name || "Course "+id, code:code || course?.code || "", products:mapped.get(id)?.products ?? []};
  });
  const assigned = new Set(current.map(course => course.id));
  const available = [...mapped.values()].filter(course => course.active && !assigned.has(course.id));
  return {current, available, unavailable};
}

export function explicitCoursePlan(options,input) {
  const {current,available} = options;
  const {removeCourseIds,addCourseCodes} = input;
  let addCourseIds = input.addCourseIds;
  if (addCourseCodes !== undefined) {
    if (addCourseIds !== undefined || !Array.isArray(addCourseCodes) ||
        addCourseCodes.some(code => typeof code !== "string" || !normalize(code) || code.length > 160))
      fail("Choose courses from the products screen.");
    const mapped = new Map(available.map(course => [normalize(course.code), course.id]));
    addCourseIds = addCourseCodes.map(code => {
      const id = mapped.get(normalize(code));
      if (!id) fail("Course "+code+" is no longer available for this request. Remove the selection or ask an administrator to check its mapping.",409);
      return id;
    });
  }
  for (const ids of [addCourseIds,removeCourseIds,input.seenCourseIds]) {
    if (!Array.isArray(ids) || ids.some(id=>!Number.isSafeInteger(id) || id<1)) fail("Choose courses from the products screen.");
  }
  const seen = new Set(input.seenCourseIds);
  if (seen.size!==current.length || current.some(course=>!seen.has(course.id))) fail("Group assignments changed. Go back to search and open the group again.",409);
  const add = new Set(addCourseIds), remove = new Set(removeCourseIds);
  if (!add.size && !remove.size) fail("Choose at least one course to add or remove.");
  const additions = available.filter(course=>add.has(course.id)), removals = current.filter(course=>remove.has(course.id));
  if (additions.length!==add.size || removals.length!==remove.size) fail("Course availability changed. Go back to search and open the products screen again.",409);
  return {
    diff:courseDiff(current.map(course=>course.id),[...add],[...remove]),
    names:Object.fromEntries([...current,...additions].map(course=>[course.id,course.name])),
    products:[...new Set(additions.flatMap(course=>course.products))],
    want:[...add]
  };
}

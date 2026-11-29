import { stringify } from 'yaml';

export const relationshipBasePath = 'arbor-relationships.base';

/** Native Bases predicates for explicit scalar/list Fileclass bindings, not a type validator. */
export function suppliedRelationshipBase(bindingProperty: string): string {
  return stringify({
    filters: 'file.ext == "md"',
    views: [
      {
        type: 'table',
        name: 'Topics',
        filters: `list(note[${JSON.stringify(bindingProperty)}]).contains("topic")`,
        order: ['file.name'],
      },
      {
        type: 'table',
        name: 'People',
        filters: `list(note[${JSON.stringify(bindingProperty)}]).contains("person")`,
        order: ['file.name'],
      },
    ],
  });
}

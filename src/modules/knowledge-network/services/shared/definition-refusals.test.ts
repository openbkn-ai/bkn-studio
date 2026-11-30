/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  DefinitionStillReferencedError,
  definitionsInDetails,
  isDefinitionLevelRefusal,
  isRelationBasicInfoRefusal,
  throwIfStillReferenced,
} from "@/modules/knowledge-network/services/shared/definition-refusals";

const backendError = (status: number, code: string, details: unknown) => ({
  isAxiosError: true,
  response: { data: { description: "refused", error_code: code, error_details: details }, status },
});

describe("definitionsInDetails", () => {
  it("names the replacement with the kind of the definition that points at it", () => {
    expect(
      definitionsInDetails(
        'object type "legacy_doctor" lifecycle replaced_by "doctor_v2": that object type is deprecated too; replace with one in use',
        { id: "doctor_v2", kind: "object_type" },
      ),
    ).toEqual([{ id: "legacy_doctor", kind: "object_type" }]);
  });

  it("names a relation that must follow a deprecated endpoint", () => {
    expect(
      definitionsInDetails(
        'relation type "order_by_doctor": endpoint object type "doctor" is deprecated, so the relation is deprecated too',
        { id: "doctor", kind: "object_type" },
      ),
    ).toEqual([{ id: "order_by_doctor", kind: "relation_type" }]);
  });

  it("names the definition an alias collides with, once", () => {
    expect(
      definitionsInDetails(
        'object type "patient" alias "医生" is the name of object type "doctor"; object type "nurse" alias "医生" is the name of object type "doctor"',
        { id: "patient", kind: "object_type" },
      ),
    ).toEqual([
      { id: "doctor", kind: "object_type" },
      { id: "nurse", kind: "object_type" },
    ]);
  });
});

describe("isDefinitionLevelRefusal", () => {
  it("tells a refusal of the aliases or lifecycle from one of a property", () => {
    expect(isDefinitionLevelRefusal({ details: 'object type "p": alias "x" appears twice' })).toBe(
      true,
    );
    expect(
      isDefinitionLevelRefusal({ details: 'object type "p": status deprecated needs a reason' }),
    ).toBe(true);
    expect(
      isDefinitionLevelRefusal({
        details: 'data property "name" aliases: alias "x" appears twice',
        property: "name",
      }),
    ).toBe(false);
  });
});

describe("throwIfStillReferenced", () => {
  it("throws the references of a definition another one still replaces with", () => {
    const references = [
      'object type "doctor" is the lifecycle replaced_by of object type "legacy"',
    ];
    let thrown: unknown;
    try {
      throwIfStillReferenced(
        backendError(409, "BknBackend.ObjectType.StillReferenced", { references }),
        { id: "doctor", kind: "object_type" },
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(DefinitionStillReferencedError);
    expect((thrown as DefinitionStillReferencedError).references).toEqual(references);
  });

  it.each([
    ["handlings", "事件类「late」用它处置事件，先在事件类的处置里去掉它"],
    // What a platform before handlings answers.
    ["handling_action", "事件类「late」用它处置事件，先在事件类的处置里去掉它"],
    ["escalation", "事件类「late」升级事件时执行它，先在事件类的升级里改掉"],
  ])(
    "says in the user's language that an event class uses an action type (via %s)",
    (via, said) => {
      const error = backendError(409, "BknBackend.ActionType.StillReferenced", {
        references: ['action type "notify" handles the events of event class "late" (Late)'],
      }) as { response: { data: Record<string, unknown> } };
      error.response.data.metadata = {
        references: [
          {
            id: "notify",
            kind: "action_type",
            message: 'action type "notify" handles the events of event class "late" (Late)',
            referrer_id: "late",
            referrer_kind: "object_type",
            via,
          },
        ],
      };
      let thrown: unknown;
      try {
        throwIfStillReferenced(error, { id: "notify", kind: "action_type" });
      } catch (caught) {
        thrown = caught;
      }
      expect((thrown as DefinitionStillReferencedError).references).toEqual([said]);
    },
  );

  it("leaves any other error alone", () => {
    expect(() =>
      throwIfStillReferenced(backendError(500, "BknBackend.ObjectType.InternalError", {}), {
        id: "doctor",
        kind: "object_type",
      }),
    ).not.toThrow();
  });
});

describe("isRelationBasicInfoRefusal", () => {
  it("takes an alias or lifecycle refusal for the basic info", () => {
    expect(
      isRelationBasicInfoRefusal({
        details: 'relation type "treats" alias "主治" is the name of object type "doctor"',
      }),
    ).toBe(true);
    expect(
      isRelationBasicInfoRefusal({
        details: 'relation type "treats" lifecycle replaced_by "x": no relation type has this id',
      }),
    ).toBe(true);
  });

  it("leaves to the mapping step a refusal that names the relation's own declarations", () => {
    expect(
      isRelationBasicInfoRefusal({
        details:
          'relation type "by_phone" fallback_for "order_for_patient": that relation type is deprecated',
      }),
    ).toBe(false);
    expect(
      isRelationBasicInfoRefusal({
        details: "a symmetric relation reads the same both ways, so it has no reverse_name",
      }),
    ).toBe(false);
  });

  it("does not read a quoted alias or id as a declaration field", () => {
    expect(
      isRelationBasicInfoRefusal({
        details: 'relation type "required" alias "importance" appears twice',
      }),
    ).toBe(true);
  });

  it("goes by the kind of declarations the save changed, when it changed only one", () => {
    // Deprecating a relation another one falls back for names fallback_for, yet the user changed
    // only the lifecycle.
    const fallbackRefused = {
      details:
        'relation type "by_phone" fallback_for "order_for_patient": the relation it stands in for is deprecated; a fallback path stands in for an active relation',
    };
    expect(isRelationBasicInfoRefusal(fallbackRefused, { definition: true, relation: false })).toBe(
      true,
    );
    expect(isRelationBasicInfoRefusal(fallbackRefused, { definition: false, relation: true })).toBe(
      false,
    );
    expect(isRelationBasicInfoRefusal(fallbackRefused, { definition: true, relation: true })).toBe(
      false,
    );
  });
});

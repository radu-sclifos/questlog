package com.radusclifos.questlog.user.dto;

import com.radusclifos.questlog.entry.EntryOwnership;
import com.radusclifos.questlog.entry.EntryStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

import java.util.List;

public record EntryPreferences(
        EntryStatus status,
        EntryOwnership ownership,
        @NotNull List<@NotNull @Positive Long> platformIds
) {}

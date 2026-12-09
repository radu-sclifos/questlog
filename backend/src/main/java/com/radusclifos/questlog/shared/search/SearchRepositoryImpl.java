package com.radusclifos.questlog.shared.search;

import jakarta.persistence.EntityManager;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.jpa.repository.support.JpaEntityInformation;
import org.springframework.data.jpa.repository.support.SimpleJpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Transactional(readOnly = true)
public class SearchRepositoryImpl<T, ID> extends SimpleJpaRepository<T, ID> implements SearchRepository<T, ID> {

    private final CriteriaSpecificationBuilder<T> builder;
    private final JpaEntityInformation<T, ?> entityInformation;
    private final EntityManager entityManager;

    public SearchRepositoryImpl(JpaEntityInformation<T, ?> entityInformation, EntityManager entityManager) {
        super(entityInformation, entityManager);
        this.entityInformation = entityInformation;
        this.entityManager = entityManager;
        this.builder = new CriteriaSpecificationBuilder<>(entityManager.getMetamodel().entity(entityInformation.getJavaType()));
    }

    @Override
    public Page<T> searchWithCriteria(SearchCriteria criteria) {
        var specification = builder.build(criteria);
        return findAll(specification, PageRequest.of(criteria.getPageNumber(), criteria.getPageSize()));
    }

    @Override
    public List<ID> searchIdsWithCriteria(SearchCriteria criteria) {
        var cb = entityManager.getCriteriaBuilder();
        var query = cb.createTupleQuery();
        var root = query.from(entityInformation.getJavaType());
        var id = root.<ID>get(entityInformation.getRequiredIdAttribute().getName());
        query.select(cb.tuple(id)).where(builder.build(criteria).toPredicate(root, query, cb));
        return entityManager.createQuery(query).getResultList().stream()
                .map(tuple -> tuple.get(id))
                .toList();
    }

    @Override
    public void validateCriteria(SearchCriteria criteria) {
        builder.validateClientCriteria(criteria);
    }

}
